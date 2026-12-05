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

export function normalizeSkillAction(raw?: string): SkillShimAction {
  const action = raw ?? 'install';
  if ((VALID_ACTIONS as readonly string[]).includes(action)) {
    return action as SkillShimAction;
  }
  throw new Error(`unknown action "${action}" (use ${VALID_ACTIONS.join(', ')})`);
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

/** Spawn a command inheriting stdio; resolves with its exit code. */
export function spawnCommand(cmd: string, args: string[]): Promise<number> {
  return new Promise((resolve, reject) => {
    const bin = process.platform === 'win32' && (cmd === 'npm' || cmd === 'npx') ? `${cmd}.cmd` : cmd;
    const child = spawn(bin, args, { stdio: 'inherit' });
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
