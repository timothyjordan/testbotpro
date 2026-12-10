import type { ChildProcess } from 'node:child_process';
import { constants as fsConstants } from 'node:fs';
import { access, mkdir } from 'node:fs/promises';
import { constants as osConstants, tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Explicit allowlist of host environment variables forwarded to sandboxed
 * subprocesses (Vitest, Playwright, target apps, and target CLIs). Keeping this
 * list minimal prevents host secrets (API keys, cloud credentials, git tokens)
 * from leaking into generated tests or target processes.
 */
export const SANDBOX_ENV_ALLOWLIST = [
  'PATH',
  'HOME',
  'USERPROFILE',
  'TMPDIR',
  'TEMP',
  'TMP',
  'SystemRoot',
  'PATHEXT',
  'ComSpec',
  'NODE_ENV',
  'CI',
  'NO_COLOR',
  'FORCE_COLOR',
  'TERM',
  'LANG',
  'LC_ALL',
  'PLAYWRIGHT_BROWSERS_PATH',
  'XDG_CACHE_HOME',
] as const;

/**
 * Build a minimal environment for sandboxed child processes from the allowlist
 * plus any explicitly requested overrides.
 */
export function buildSandboxEnv(
  extra?: Record<string, string | undefined>,
  source: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of SANDBOX_ENV_ALLOWLIST) {
    const value = source[key];
    if (value !== undefined) env[key] = value;
  }
  env.CI = 'true';
  env.NO_COLOR = '1';
  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      if (value !== undefined) env[key] = value;
    }
  }
  return env;
}

/**
 * Map a child process `(code, signal)` pair to a POSIX-style numeric exit code.
 * Signal-terminated children (`code === null`) always map to a non-zero code
 * (`128 + signum`, or `1` if the signal number is unknown).
 */
export function exitCodeFromClose(
  code: number | null,
  signal: NodeJS.Signals | null,
): number {
  if (code !== null) return code;
  if (signal !== null) {
    const sigNum = osConstants.signals[signal];
    return typeof sigNum === 'number' ? 128 + sigNum : 1;
  }
  return 1;
}

/**
 * Send a signal to a child process, preferring its process group when detached
 * on POSIX systems so grandchildren are also signalled.
 */
export function signalChild(proc: ChildProcess, sig: NodeJS.Signals, detached = false): void {
  if (detached && process.platform !== 'win32' && proc.pid !== undefined) {
    try {
      process.kill(-proc.pid, sig);
      return;
    } catch {
      // Fall through to direct child signal.
    }
  }
  try {
    proc.kill(sig);
  } catch {
    // Process already exited.
  }
}

/**
 * Resolve the base directory for sandbox work dirs. Uses `explicitBaseDir` when
 * provided; otherwise prefers `<projectRoot>/.tmp-testbotpro` if writable,
 * falling back to `<tmpdir>/testbotpro-sandbox` (for read-only installs such as
 * global npm/npx directories).
 */
export async function resolveSandboxBaseDir(
  explicitBaseDir: string | undefined,
  projectRoot: string,
): Promise<string> {
  if (explicitBaseDir) return explicitBaseDir;
  const preferred = join(projectRoot, '.tmp-testbotpro');
  try {
    await mkdir(preferred, { recursive: true });
    await access(preferred, fsConstants.W_OK);
    return preferred;
  } catch {
    const fallback = join(tmpdir(), 'testbotpro-sandbox');
    await mkdir(fallback, { recursive: true });
    return fallback;
  }
}
