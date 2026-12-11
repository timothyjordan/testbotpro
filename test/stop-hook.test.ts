import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HOOK_SCRIPT = fileURLToPath(
  new URL('../harness/claude/hooks/stop-testbotpro.mjs', import.meta.url),
);

function initTempGitRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tbp-stop-hook-'));
  execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir, stdio: 'ignore' });
  writeFileSync(join(dir, 'app.js'), 'export const v = 1;\n', 'utf8');
  execFileSync('git', ['add', 'app.js'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir, stdio: 'ignore' });
  return dir;
}

function runHook(
  cwd: string,
  env: Record<string, string | undefined> = {},
  args: string[] = [],
  input?: string,
): string {
  return execFileSync(process.execPath, [HOOK_SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    ...(input !== undefined ? { input } : {}),
  });
}

describe('stop-testbotpro hook (AUD-021)', () => {
  it('detects modified .js and untracked .ts files while excluding .spec.ts, .test.ts, and .d.ts', () => {
    const dir = initTempGitRepo();
    try {
      writeFileSync(join(dir, 'app.js'), 'export const v = 2;\n', 'utf8');
      writeFileSync(join(dir, 'new-module.ts'), 'export const x = 1;\n', 'utf8');
      writeFileSync(join(dir, 'new-module.spec.ts'), 'export {};\n', 'utf8');
      writeFileSync(join(dir, 'new-module.test.ts'), 'export {};\n', 'utf8');
      writeFileSync(join(dir, 'types.d.ts'), 'export type T = number;\n', 'utf8');

      const stdout = runHook(dir);
      const parsed = JSON.parse(stdout) as { systemMessage: string };
      expect(parsed.systemMessage).toContain('app.js');
      expect(parsed.systemMessage).toContain('new-module.ts');
      expect(parsed.systemMessage).not.toContain('new-module.spec.ts');
      expect(parsed.systemMessage).not.toContain('new-module.test.ts');
      expect(parsed.systemMessage).not.toContain('types.d.ts');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects leading-dash and shell-metacharacter TESTBOTPRO_BASE_REF values safely', () => {
    const dir = initTempGitRepo();
    try {
      writeFileSync(join(dir, 'app.js'), 'export const v = 2;\n', 'utf8');
      const marker = join(dir, 'pwned');

      const dashOut = runHook(dir, { TESTBOTPRO_BASE_REF: '--output=pwned' });
      expect(dashOut.trim()).toBe('');
      expect(existsSync(marker)).toBe(false);

      const metaOut = runHook(dir, { TESTBOTPRO_BASE_REF: `HEAD; touch ${marker}` });
      expect(metaOut.trim()).toBe('');
      expect(existsSync(marker)).toBe(false);

      const newlineOut = runHook(dir, { TESTBOTPRO_BASE_REF: 'HEAD\n--stat' });
      expect(newlineOut.trim()).toBe('');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('uses consistent cwd-relative paths when run from a repo subdirectory', () => {
    const dir = initTempGitRepo();
    try {
      const subDir = join(dir, 'packages', 'pkg-a');
      mkdirSync(subDir, { recursive: true });
      writeFileSync(join(subDir, 'tracked.ts'), 'export const a = 1;\n', 'utf8');
      execFileSync('git', ['add', 'packages/pkg-a/tracked.ts'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'add pkg-a'], { cwd: dir, stdio: 'ignore' });

      writeFileSync(join(subDir, 'tracked.ts'), 'export const a = 2;\n', 'utf8');
      writeFileSync(join(subDir, 'untracked.ts'), 'export const b = 1;\n', 'utf8');

      const stdout = runHook(subDir);
      const parsed = JSON.parse(stdout) as { systemMessage: string };
      expect(parsed.systemMessage).toContain('  - tracked.ts');
      expect(parsed.systemMessage).toContain('  - untracked.ts');
      expect(parsed.systemMessage).not.toContain('packages/pkg-a/');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('supports --plain for generic Git hooks and --format cursor for Cursor stop hooks', () => {
    const dir = initTempGitRepo();
    try {
      writeFileSync(join(dir, 'app.js'), 'export const v = 2;\n', 'utf8');

      const plainOut = runHook(dir, {}, ['--plain']);
      expect(plainOut.startsWith('testbotpro: 1 source file(s) changed')).toBe(true);
      expect(plainOut).toContain('  - app.js');

      const formatPlainOut = runHook(dir, {}, ['--format=plain']);
      expect(formatPlainOut).toBe(plainOut);

      const cursorOut = runHook(
        dir,
        {},
        ['--format', 'cursor'],
        JSON.stringify({ status: 'completed', loop_count: 0 }),
      );
      const parsedCursor = JSON.parse(cursorOut) as { followup_message: string };
      expect(parsedCursor.followup_message).toContain('app.js');

      const cursorLoopOut = runHook(
        dir,
        {},
        ['--format', 'cursor'],
        JSON.stringify({ status: 'completed', loop_count: 1 }),
      );
      expect(cursorLoopOut.trim()).toBe('');

      const cursorAbortedOut = runHook(
        dir,
        {},
        ['--format', 'cursor'],
        JSON.stringify({ status: 'aborted', loop_count: 0 }),
      );
      expect(cursorAbortedOut.trim()).toBe('');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('supports --format antigravity using stdin cwd and continuationActive / terminationReason guards', () => {
    const dir = initTempGitRepo();
    try {
      const agentsDir = join(dir, '.agents');
      mkdirSync(agentsDir, { recursive: true });
      writeFileSync(join(dir, 'app.js'), 'export const v = 2;\n', 'utf8');

      // Antigravity runs hooks from `.agents/` and passes the workspace path in stdin `cwd`.
      const continueOut = runHook(
        agentsDir,
        {},
        ['--format', 'antigravity'],
        JSON.stringify({
          cwd: dir,
          executionNum: 0,
          continuationActive: false,
          terminationReason: 'NO_TOOL_CALL',
        }),
      );
      const parsedContinue = JSON.parse(continueOut) as { decision: string; reason: string };
      expect(parsedContinue.decision).toBe('continue');
      expect(parsedContinue.reason).toContain('app.js');

      // Guard against repeat loop when continuationActive is true
      const loopOut = runHook(
        agentsDir,
        {},
        ['--format', 'antigravity'],
        JSON.stringify({
          cwd: dir,
          executionNum: 1,
          continuationActive: true,
          terminationReason: 'NO_TOOL_CALL',
        }),
      );
      expect(JSON.parse(loopOut)).toEqual({});

      // Guard against continuing on USER_CANCELED or ERROR
      const canceledOut = runHook(
        agentsDir,
        {},
        ['--format', 'antigravity'],
        JSON.stringify({
          cwd: dir,
          executionNum: 0,
          continuationActive: false,
          terminationReason: 'USER_CANCELED',
        }),
      );
      expect(JSON.parse(canceledOut)).toEqual({});
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
