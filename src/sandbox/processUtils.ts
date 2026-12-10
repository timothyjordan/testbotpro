import type { ChildProcess } from 'node:child_process';
import { constants as fsConstants, existsSync, rmSync } from 'node:fs';
import { access, mkdir, mkdtemp } from 'node:fs/promises';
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

const activeTrackedProcs = new Map<ChildProcess, boolean>();
let signalHooksAttached = false;

function handleParentSignal(sig: NodeJS.Signals): void {
  for (const [proc, detached] of activeTrackedProcs) {
    signalChild(proc, sig, detached);
  }
  activeTrackedProcs.clear();
  detachSignalHooks();
  try {
    process.kill(process.pid, sig);
  } catch {
    process.exit(1);
  }
}

const onParentSigint = () => handleParentSignal('SIGINT');
const onParentSigterm = () => handleParentSignal('SIGTERM');

function attachSignalHooks(): void {
  if (signalHooksAttached) return;
  signalHooksAttached = true;
  process.on('SIGINT', onParentSigint);
  process.on('SIGTERM', onParentSigterm);
}

function detachSignalHooks(): void {
  if (!signalHooksAttached) return;
  signalHooksAttached = false;
  process.off('SIGINT', onParentSigint);
  process.off('SIGTERM', onParentSigterm);
}

/**
 * Track an active child process so parent SIGINT/SIGTERM forwards the signal
 * to the child (and its process group when detached). Hooks are removed as soon
 * as no tracked children remain so process listeners never leak.
 */
export function trackChildProcess(proc: ChildProcess, detached: boolean): void {
  if (activeTrackedProcs.size === 0) attachSignalHooks();
  activeTrackedProcs.set(proc, detached);
  proc.once('exit', () => untrackChildProcess(proc));
  proc.once('close', () => untrackChildProcess(proc));
}

export function untrackChildProcess(proc: ChildProcess): void {
  activeTrackedProcs.delete(proc);
  if (activeTrackedProcs.size === 0) detachSignalHooks();
}

let cachedFallbackBaseDir: string | undefined;

async function getPrivateFallbackBaseDir(): Promise<string> {
  if (cachedFallbackBaseDir && existsSync(cachedFallbackBaseDir)) {
    return cachedFallbackBaseDir;
  }
  // mkdtemp creates an unpredictable directory with mode 0700 owned by the
  // current user, preventing pre-created shared-/tmp symlink or hijack attacks.
  const dir = await mkdtemp(join(tmpdir(), 'testbotpro-sandbox-'));
  cachedFallbackBaseDir = dir;
  process.once('exit', () => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // best effort cleanup on exit
    }
  });
  return dir;
}

export const DEFAULT_SANDBOX_RUN_TIMEOUT_MS = 300_000;

/**
 * Resolve the whole-run timeout for sandboxed test runners (Vitest, Playwright).
 * Uses `explicitMs` when provided, then `TESTBOTPRO_RUN_TIMEOUT_MS` when set to
 * a positive finite number, falling back to `defaultMs` (300_000 ms).
 */
export function resolveRunTimeoutMs(
  explicitMs?: number,
  env: NodeJS.ProcessEnv = process.env,
  defaultMs = DEFAULT_SANDBOX_RUN_TIMEOUT_MS,
): number {
  if (explicitMs !== undefined) return explicitMs;
  const raw = env.TESTBOTPRO_RUN_TIMEOUT_MS;
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return defaultMs;
}

/**
 * Resolve the base directory for sandbox work dirs. Uses `explicitBaseDir` when
 * provided; otherwise prefers `<projectRoot>/.tmp-testbotpro` if writable,
 * falling back to a private 0700 `mkdtemp` directory under `os.tmpdir()` (for
 * read-only installs such as global npm/npx directories).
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
    return getPrivateFallbackBaseDir();
  }
}
