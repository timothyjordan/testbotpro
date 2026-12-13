import { spawn } from 'node:child_process';
import { NAME } from '../version.js';

export const SKILLS_PKG = 'skills@1.10.1';
export const SKILLS_REPO = 'timothyjordan/testbotpro';
export const SKILL_NAME = 'testbotpro';

const VALID_ACTIONS = [
  'install',
  'add',
  'remove',
  'uninstall',
  'check',
  'update',
  'list',
] as const;

export type SkillShimAction = (typeof VALID_ACTIONS)[number];

export interface SkillShimOptions {
  global?: boolean;
  agent?: string[];
  yes?: boolean;
  extraArgs?: string[];
}

export type CommandRunner = (cmd: string, args: string[]) => Promise<number>;

export function isValidSkillAction(raw: string): raw is SkillShimAction {
  return (VALID_ACTIONS as readonly string[]).includes(raw);
}

export function normalizeSkillAction(raw?: string): SkillShimAction {
  const action = raw ?? 'install';
  if (isValidSkillAction(action)) {
    return action;
  }
  throw new Error(`unknown action "${action}" (use ${VALID_ACTIONS.join(', ')})`);
}

const REMOVED_FLAGS = new Set(['-o', '--output', '--target', '--link', '--project', '--force']);

function assertNoRemovedFlags(tokens: string[]): void {
  const removed = tokens.find((t) => REMOVED_FLAGS.has(t.split('=')[0]!));
  if (removed) {
    throw new Error(
      `flag "${removed}" was removed when testbotpro skill moved to npx skills (run "testbotpro skill --help" or pass npx skills flags like --json / --copy)`,
    );
  }
}

/** Reject removed legacy flags and `--check`/`--dry-run` on `testbotpro install`. */
export function assertValidInstallArgs(extraArgs: string[]): void {
  assertNoRemovedFlags(extraArgs);
  const checkFlag = extraArgs.find((t) => {
    const flag = t.split('=')[0];
    return flag === '--check' || flag === '--dry-run';
  });
  if (checkFlag) {
    throw new Error(
      `flag "${checkFlag}" is not supported on "testbotpro install" (use "testbotpro skill check" instead)`,
    );
  }
}

/**
 * Resolve `[action] [extraArgs...]` from Commander when unknown flags may precede
 * an action (e.g. `skill --all remove`) or appear with no action (`skill --copy`).
 * Legacy `--check` / `--dry-run` flags map to `check` so scripts never trigger an install.
 */
export function resolveSkillInvocation(
  action: string | undefined,
  extraArgs: string[],
): { action: SkillShimAction; extraArgs: string[] } {
  const allTokens = action === undefined ? extraArgs : [action, ...extraArgs];
  assertNoRemovedFlags(allTokens);
  if (action === undefined) {
    return { action: 'install', extraArgs };
  }
  if (!action.startsWith('-')) {
    const resolved = normalizeSkillAction(action);
    const checkFlag = extraArgs.find((arg) => arg === '--check' || arg === '--dry-run');
    if (checkFlag && resolved !== 'check') {
      throw new Error(
        `flag "${checkFlag}" is not supported with "testbotpro skill ${resolved}" (use "testbotpro skill check" instead)`,
      );
    }
    return { action: resolved, extraArgs };
  }
  const all = [action, ...extraArgs];
  const nonFlagIdx = all.findIndex((arg) => !arg.startsWith('-'));
  if (nonFlagIdx !== -1) {
    const token = all[nonFlagIdx]!;
    if (!isValidSkillAction(token)) {
      throw new Error(
        `unknown action "${token}" (unknown flags like "${action}" are forwarded to npx skills; put the action first: ${VALID_ACTIONS.join(', ')})`,
      );
    }
    const rest = [...all.slice(0, nonFlagIdx), ...all.slice(nonFlagIdx + 1)];
    const checkFlag = rest.find((arg) => arg === '--check' || arg === '--dry-run');
    if (checkFlag && token !== 'check') {
      throw new Error(
        `flag "${checkFlag}" is not supported with "testbotpro skill ${token}" (use "testbotpro skill check" instead)`,
      );
    }
    return { action: token, extraArgs: rest };
  }
  const legacyCheckIdx = all.findIndex((arg) => arg === '--check' || arg === '--dry-run');
  if (legacyCheckIdx !== -1) {
    return {
      action: 'check',
      extraArgs: all.filter((arg) => arg !== '--check' && arg !== '--dry-run'),
    };
  }
  return { action: 'install', extraArgs: all };
}

/** Build the argument list passed to `npx` for `npx -y skills@<version> ...`. */
export function buildSkillsArgs(action: SkillShimAction, opts: SkillShimOptions): string[] {
  const agentFlags = (opts.agent ?? []).flatMap((a) => ['-a', a]);
  const extra = opts.extraArgs ?? [];

  if (action === 'install' || action === 'add') {
    return [
      '-y',
      SKILLS_PKG,
      'add',
      SKILLS_REPO,
      '--skill',
      SKILL_NAME,
      ...(opts.global ? ['-g'] : []),
      ...agentFlags,
      ...(opts.yes ? ['-y'] : []),
      ...extra,
    ];
  }

  if (action === 'remove' || action === 'uninstall') {
    return [
      '-y',
      SKILLS_PKG,
      'remove',
      SKILL_NAME,
      ...(opts.global ? ['-g'] : []),
      ...agentFlags,
      ...(opts.yes ? ['-y'] : []),
      ...extra,
    ];
  }

  if (action === 'list') {
    return ['-y', SKILLS_PKG, 'list', ...(opts.global ? ['-g'] : []), ...agentFlags, ...extra];
  }

  // `check` and `update` take no repo or skill argument, but forward shared flags.
  return [
    '-y',
    SKILLS_PKG,
    action,
    ...(opts.global ? ['-g'] : []),
    ...agentFlags,
    ...(opts.yes ? ['-y'] : []),
    ...extra,
  ];
}

/** Quote and escape a command + args for Windows cmd.exe /d /s /c without DEP0190. */
export function formatWindowsCommand(cmd: string, args: string[]): string {
  const quoteArg = (arg: string): string => {
    if (arg.length === 0) return '""';
    // Double-quote args containing whitespace or cmd metacharacters; break out of quotes for ^%.
    if (/[\s"&|<>^%()!]/.test(arg)) {
      const escaped = arg
        .replace(/(\\*)"/g, '$1$1\\"')
        .replace(/(\\+)$/, '$1$1')
        .replace(/%/g, '"^%"');
      return `"${escaped}"`;
    }
    return arg;
  };
  return [quoteArg(cmd), ...args.map(quoteArg)].join(' ');
}

/** Spawn a command inheriting stdio; resolves with its exit code. */
export function spawnCommand(cmd: string, args: string[]): Promise<number> {
  return new Promise((resolve, reject) => {
    const child =
      process.platform === 'win32'
        ? spawn(formatWindowsCommand(cmd, args), { stdio: 'inherit', shell: true })
        : spawn(cmd, args, { stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

/** Return true when the post-install `/testbotpro init` next-step prompt should be printed. */
export function shouldPrintPostInstallPrompt(
  action: SkillShimAction,
  opts: SkillShimOptions,
): boolean {
  if (action !== 'install' && action !== 'add') return false;
  const extra = opts.extraArgs ?? [];
  return !extra.some((arg) => arg === '--json' || arg.startsWith('--json='));
}

/** Format the post-install next-step guidance shown after installing the skill. */
export function formatPostInstallPrompt(): string {
  return [
    '',
    'Next step: wire testbotpro into your agent rules so it runs automatically.',
    'In your coding agent, run:',
    '',
    '  /testbotpro init',
    '',
    '(Or ask: "run testbotpro init" in agents without slash commands.)',
    'This inspects your AGENTS.md / CLAUDE.md, recommends repo vs. global placement,',
    'and optionally sets up the post-change stop hook.',
  ].join('\n');
}

/** Delegate `testbotpro skill [action]` directly to `npx -y skills ...`. */
export async function runSkillShim(
  action: SkillShimAction,
  opts: SkillShimOptions,
  deps: { run?: CommandRunner; log?: (msg: string) => void } = {},
): Promise<number> {
  const run = deps.run ?? spawnCommand;
  const log = deps.log ?? ((m: string) => console.log(m));
  const code = await run('npx', buildSkillsArgs(action, opts));
  if (code === 0 && shouldPrintPostInstallPrompt(action, opts)) {
    log(formatPostInstallPrompt());
  }
  return code;
}

/** Build the argument list passed to the newly installed `testbotpro` binary after `npm install -g`. */
export function buildGlobalHandoffArgs(opts: SkillShimOptions): string[] {
  const agentFlags = (opts.agent ?? []).flatMap((a) => ['-a', a]);
  const extra = opts.extraArgs ?? [];
  return ['skill', 'install', '-g', ...agentFlags, ...(opts.yes ? ['-y'] : []), ...extra];
}

function isEnoentError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'ENOENT';
}

/**
 * Delegate `testbotpro install` to `npx -y skills add timothyjordan/testbotpro --skill testbotpro`.
 * When `opts.global` is true (`testbotpro -g install` or `testbotpro install -g`), runs
 * `npm install -g testbotpro` first, aborts if that fails, and hands off skill installation to
 * the newly installed `testbotpro skill install -g ...` binary (falling back to `npx` only if
 * `testbotpro` is not on `PATH`).
 */
export async function runInstallShim(
  opts: SkillShimOptions,
  deps: { run?: CommandRunner; log?: (msg: string) => void; platform?: NodeJS.Platform } = {},
): Promise<number> {
  assertValidInstallArgs(opts.extraArgs ?? []);
  const run = deps.run ?? spawnCommand;
  const log = deps.log ?? ((m: string) => console.log(m));
  const platform = deps.platform ?? process.platform;

  if (opts.global) {
    log(`Installing ${NAME} globally (npm install -g ${NAME})...`);
    const npmCode = await run('npm', ['install', '-g', NAME]);
    if (npmCode !== 0) return npmCode;
    log(`Installed ${NAME} globally. Installing the agent skill...`);

    try {
      const handoffCode = await run(NAME, buildGlobalHandoffArgs(opts));
      if (!(handoffCode === 9009 && platform === 'win32')) {
        return handoffCode;
      }
    } catch (err) {
      if (!isEnoentError(err)) throw err;
    }
  }

  const code = await run('npx', buildSkillsArgs('install', opts));
  if (code === 0 && shouldPrintPostInstallPrompt('install', opts)) {
    log(formatPostInstallPrompt());
  }
  return code;
}
