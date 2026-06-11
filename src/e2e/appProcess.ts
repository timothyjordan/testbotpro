import { type ChildProcess, spawn } from 'node:child_process';

export interface BootSpec {
  /** Start command in argv form (no shell). */
  start: string[];
  /** cwd for the spawned process. */
  appDir: string;
  /** Route polled until 200 before the app is considered ready. */
  healthPath: string;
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

/**
 * Boot a target app on an ephemeral port and wait until it is healthy. The app
 * MUST bind `:0` and print `TESTBOTPRO_PORT=<n>` on listen; reading the actual
 * chosen port from stdout is the only race-free way to avoid CI port
 * collisions. Returns a structured result rather than throwing so the executor
 * can surface a boot failure as a file-level non-finding (environment), never
 * as a false bug.
 */
export async function bootApp(spec: BootSpec): Promise<BootResult> {
  const childEnv: NodeJS.ProcessEnv = { CI: 'true', NO_COLOR: '1', TESTBOTPRO_E2E: '1' };
  for (const [k, v] of Object.entries(process.env)) {
    if (!k.startsWith('VITEST')) childEnv[k] = v;
  }

  const [cmd, ...args] = spec.start;
  if (!cmd) return { ok: false, error: 'empty start command' };

  // detached so the whole process group can be signalled on teardown.
  const proc = spawn(cmd, args, { cwd: spec.appDir, env: childEnv, detached: true });

  const portResult = await readPort(proc, spec.bootTimeoutMs ?? 10_000);
  if (!portResult.ok) {
    await killProc(proc);
    return { ok: false, error: portResult.error };
  }

  const baseUrl = `http://127.0.0.1:${portResult.port}`;
  const healthy = await waitHealthy(
    baseUrl + spec.healthPath,
    spec.healthTimeoutMs ?? 5_000,
  );
  if (!healthy) {
    await killProc(proc);
    return { ok: false, error: `app did not become healthy at ${spec.healthPath}` };
  }

  return {
    ok: true,
    app: { baseUrl, stop: () => killProc(proc) },
  };
}

function readPort(
  proc: ChildProcess,
  timeoutMs: number,
): Promise<{ ok: true; port: number } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    let buffer = '';
    let settled = false;
    const finish = (r: { ok: true; port: number } | { ok: false; error: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(r);
    };
    const timer = setTimeout(
      () => finish({ ok: false, error: 'app did not print TESTBOTPRO_PORT in time' }),
      timeoutMs,
    );
    proc.stdout?.on('data', (d: Buffer) => {
      buffer += d.toString();
      const m = /TESTBOTPRO_PORT=(\d+)/.exec(buffer);
      if (m) finish({ ok: true, port: Number(m[1]) });
    });
    proc.stderr?.on('data', () => {});
    proc.on('exit', (code) =>
      finish({ ok: false, error: `app exited (code ${code ?? 'null'}) before listening` }),
    );
    proc.on('error', (err) => finish({ ok: false, error: `failed to spawn app: ${String(err)}` }));
  });
}

async function waitHealthy(url: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status === 200) return true;
    } catch {
      // not up yet
    }
    await delay(100);
  }
  return false;
}

/** SIGTERM the process group, then SIGKILL after a grace period. */
function killProc(proc: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    if (proc.exitCode !== null || proc.signalCode !== null || proc.pid === undefined) {
      resolve();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve();
    };
    proc.on('close', finish);
    signal(proc, 'SIGTERM');
    const timer = setTimeout(() => {
      signal(proc, 'SIGKILL');
      finish();
    }, 2_000);
  });
}

function signal(proc: ChildProcess, sig: NodeJS.Signals): void {
  try {
    // Negative pid signals the whole detached group; fall back to the pid.
    if (proc.pid !== undefined) process.kill(-proc.pid, sig);
  } catch {
    try {
      proc.kill(sig);
    } catch {
      // already gone
    }
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
