import { spawn } from 'node:child_process';
import { NAME } from '../version.js';
import type { SkillRunDeps, SkillRunOptions, SkillRunResult } from './run.js';

/**
 * Deps for the one-step installer, injected so the npm side-effect and the skill
 * run are both faked in tests. `globalInstall` performs `npm install -g testbotpro`;
 * `runSkill` + `skillDeps` are the normal skill installer.
 */
export interface InstallDeps {
  globalInstall: () => Promise<void>;
  runSkill: (opts: SkillRunOptions, deps: SkillRunDeps) => Promise<SkillRunResult>;
  skillDeps: SkillRunDeps;
  log: (msg: string) => void;
}

/**
 * `testbotpro install`: install the CLI globally, then install the agent skill.
 * The global install runs first; if it fails the skill step is skipped (the error
 * propagates) so we never report success on a half-done install.
 */
export async function runInstall(opts: SkillRunOptions, deps: InstallDeps): Promise<SkillRunResult> {
  deps.log(`Installing ${NAME} globally (npm install -g ${NAME})...`);
  await deps.globalInstall();
  deps.log(`Installed ${NAME} globally. Installing the agent skill...`);
  return deps.runSkill(opts, deps.skillDeps);
}

/** Spawn `npm install -g testbotpro`, inheriting stdio; rejects on a non-zero exit. */
export function spawnGlobalInstall(): Promise<void> {
  return new Promise((resolve, reject) => {
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const child = spawn(npm, ['install', '-g', NAME], { stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`npm install -g ${NAME} exited with code ${code}`)),
    );
  });
}
