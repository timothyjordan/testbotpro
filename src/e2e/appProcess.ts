import { type ChildProcess, spawn } from 'node:child_process';
import { buildSandboxEnv, signalChild } from '../sandbox/processUtils.js';
import { resolveSameOriginUrl } from './url.js';

export interface BootSpec {
  /** Start command in argv form (no shell). */
  start: string[];
  /** cwd for the spawned process. */
  appDir: string;
  /** Route polled until 200 before the app is considered ready. */
  healthPath: string;
  /** Optional explicit environment variables merged on top of the sandbox allowlist. */
  env?: Record<string, string>;
  /** Max time to wait for the TESTBOTPRO_PORT line. Default 10s. */
  bootTimeoutMs?: number;
  /** Max time to wait for the health route to return 200. Default 5s. */
  healthTimeoutMs?: number;
}

export interface AppHandle {
  baseUrl: string;
  /** Terminate the app (SIGTERM, then SIGKILL after a grace period). */
  stop(): Promise<void>;
}

export type BootResult = { ok: true; app: AppHandle } | { ok: false; error: string };

const activeProcs = new Set<ChildProcess>();
let signalHooksAttached = false;

function handleParentSignal(sig: NodeJS.Signals): void {
  for (const proc of activeProcs) {
    signalChild(proc, sig, true);
  }
  activeProcs.clear();
  detachSignalHooks();
  try {
    process.kill(process.pid, sig);
  } catch {
    process.exit(1);
  }
}

const onSigint = () => handleParentSignal('SIGINT');
const onSigterm = () => handleParentSignal('SIGTERM');

function attachSignalHooks(): void {
  if (signalHooksAttached) return;
  signalHooksAttached = true;
  process.on('SIGINT', onSigint);
  process.on('SIGTERM', onSigterm);
}

function detachSignalHooks(): void {
  if (!signalHooksAttached) return;
  signalHooksAttached = false;
  process.off('SIGINT', onSigint);
  process.off('SIGTERM', onSigterm);
}

function trackProc(proc: ChildProcess): void {
  if (activeProcs.size === 0) attachSignalHooks();
  activeProcs.add(proc);
  proc.once('exit', () => untrackProc(proc));
}

function untrackProc(proc: ChildProcess): void {
  activeProcs.delete(proc);
  if (activeProcs.size === 0) detachSignalHooks();
}

/**
 * Boot a target app on an ephemeral port and wait until it is healthy. The app
 * MUST bind `:0` and print `TESTBOTPRO_PORT=<n>` on listen; reading the actual
 * chosen port from stdout is the only race-free way to avoid CI port
 * collisions. Returns a structured result rather than throwing so the executor
 * can surface a boot failure as a file-level non-finding (environment), never
 * as a false bug.
 */
export async function bootApp(spec: BootSpec): Promise<BootResult> {
  const childEnv = buildSandboxEnv({ TESTBOTPRO_E2E: '1', ...(spec.env ?? {}) });

  const [cmd, ...args] = spec.start;
  if (!cmd) return { ok: false, error: 'empty start command' };

  const detached = process.platform !== 'win32';
  // detached on POSIX so the whole process group can be signalled on teardown.
  const proc = spawn(cmd, args, { cwd: spec.appDir, env: childEnv, detached });
  trackProc(proc);

  const portResult = await readPort(proc, spec.bootTimeoutMs ?? 10_000);
  if (!portResult.ok) {
    await killProc(proc, detached);
    return { ok: false, error: portResult.error };
  }

  const baseUrl = `http://127.0.0.1:${portResult.port}`;
  let healthUrl: string;
  try {
    healthUrl = resolveSameOriginUrl(baseUrl, spec.healthPath);
  } catch (err) {
    await killProc(proc, detached);
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  const healthy = await waitHealthy(healthUrl, spec.healthTimeoutMs ?? 5_000);
  if (!healthy) {
    await killProc(proc, detached);
    return { ok: false, error: `app did not become healthy at ${spec.healthPath}` };
  }

  return {
    ok: true,
    app: { baseUrl, stop: () => killProc(proc, detached) },
  };
}

function readPort(
  proc: ChildProcess,
  timeoutMs: number,
): Promise<{ ok: true; port: number } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    let buffer = '';
    let settled = false;
    const onData = (d: Buffer) => {
      buffer += d.toString();
      const m = /TESTBOTPRO_PORT=(\d+)/.exec(buffer);
      if (m) finish({ ok: true, port: Number(m[1]) });
    };
    const onExit = (code: number | null) =>
      finish({ ok: false, error: `app exited (code ${code ?? 'null'}) before listening` });
    const onError = (err: Error) =>
      finish({ ok: false, error: `failed to spawn app: ${String(err)}` });

    const finish = (r: { ok: true; port: number } | { ok: false; error: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      proc.stdout?.off('data', onData);
      proc.stdout?.resume();
      proc.off('exit', onExit);
      proc.off('error', onError);
      buffer = '';
      resolve(r);
    };

    const timer = setTimeout(
      () => finish({ ok: false, error: 'app did not print TESTBOTPRO_PORT in time' }),
      timeoutMs,
    );
    proc.stdout?.on('data', onData);
    proc.stderr?.resume();
    proc.on('exit', onExit);
    proc.on('error', onError);
  });
}

async function waitHealthy(url: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const remainingMs = Math.max(100, deadline - Date.now());
      const res = await fetch(url, { signal: AbortSignal.timeout(remainingMs) });
      if (res.status === 200) return true;
    } catch {
      // not up yet
    }
    const waitMs = Math.min(100, Math.max(0, deadline - Date.now()));
    if (waitMs > 0) await delay(waitMs);
  }
  return false;
}

/** SIGTERM the process group, then SIGKILL after a grace period. */
function killProc(proc: ChildProcess, detached: boolean): Promise<void> {
  return new Promise((resolve) => {
    if (proc.exitCode !== null || proc.signalCode !== null || proc.pid === undefined) {
      untrackProc(proc);
      resolve();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      untrackProc(proc);
      resolve();
    };
    proc.once('close', finish);
    signalChild(proc, 'SIGTERM', detached);
    const timer = setTimeout(() => {
      signalChild(proc, 'SIGKILL', detached);
      finish();
    }, 2_000);
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
