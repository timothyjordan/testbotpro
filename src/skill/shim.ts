import { spawn } from 'node:child_process';
import { NAME } from '../version.js';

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

/**
 * Resolve `[action] [extraArgs...]` from Commander when unknown flags may precede
 * an action (e.g. `skill --all remove`) or appear with no action (`skill --copy`).
 */
export function resolveSkillInvocation(
  action: string | undefined,
  extraArgs: string[],
): { action: SkillShimAction; extraArgs: string[] } {
  if (action === undefined) {
    return { action: 'install', extraArgs };
  }
  if (!action.startsWith('-')) {
    return { action: normalizeSkillAction(action), extraArgs };
  }
  const all = [action, ...extraArgs];
  const idx = all.findIndex((arg) => !arg.startsWith('-') && isValidSkillAction(arg));
  if (idx !== -1) {
    const found = all[idx] as SkillShimAction;
    return { action: found, extraArgs: [...all.slice(0, idx), ...all.slice(idx + 1)] };
  }
  return { action: 'install', extraArgs: all };
}

/** Build the argument list passed to `npx` for `npx -y skills ...`. */
export function buildSkillsArgs(action: SkillShimAction, opts: SkillShimOptions): string[] {
  const agentFlags = (opts.agent ?? []).flatMap((a) => ['-a', a]);
  const extra = opts.extraArgs ?? [];

  if (action === 'install' || action === 'add') {
    return [
      '-y',
      'skills',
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
      'skills',
      'remove',
      SKILL_NAME,
      ...(opts.global ? ['-g'] : []),
      ...agentFlags,
      ...(opts.yes ? ['-y'] : []),
      ...extra,
    ];
  }

  if (action === 'list') {
    return ['-y', 'skills', 'list', ...(opts.global ? ['-g'] : []), ...agentFlags, ...extra];
  }

  // `check` and `update` take no repo or skill argument.
  return ['-y', 'skills', action, ...extra];
}

/** Quote and escape a command + args for Windows cmd.exe without DEP0190. */
export function formatWindowsCommand(cmd: string, args: string[]): string {
  const quoteArg = (arg: string): string => {
    if (arg.length === 0) return '""';
    // Double-quote args containing whitespace or cmd metacharacters, escaping inner quotes and %.
    if (/[\s"&|<>^%()!]/.test(arg)) {
      const escaped = arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1').replace(/%/g, '%%');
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

/** Delegate `testbotpro skill [action]` directly to `npx -y skills ...`. */
export async function runSkillShim(
  action: SkillShimAction,
  opts: SkillShimOptions,
  deps: { run?: CommandRunner } = {},
): Promise<number> {
  const run = deps.run ?? spawnCommand;
  return run('npx', buildSkillsArgs(action, opts));
}

/**
 * Delegate `testbotpro install` to `npx -y skills add timothyjordan/testbotpro --skill testbotpro`.
 * When `opts.global` is true (`testbotpro -g install` or `testbotpro install -g`), runs
 * `npm install -g testbotpro` first and aborts without installing the skill if that fails.
 */
export async function runInstallShim(
  opts: SkillShimOptions,
  deps: { run?: CommandRunner; log?: (msg: string) => void } = {},
): Promise<number> {
  const run = deps.run ?? spawnCommand;
  const log = deps.log ?? ((m: string) => console.log(m));

  if (opts.global) {
    log(`Installing ${NAME} globally (npm install -g ${NAME})...`);
    const npmCode = await run('npm', ['install', '-g', NAME]);
    if (npmCode !== 0) return npmCode;
    log(`Installed ${NAME} globally. Installing the agent skill...`);
  }

  return run('npx', buildSkillsArgs('install', opts));
}
