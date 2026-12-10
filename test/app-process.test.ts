import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { bootApp } from '../src/e2e/appProcess.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tbp-app-process-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('bootApp (src/e2e/appProcess.ts)', () => {
  it('returns an error when the start command is empty', async () => {
    const dir = makeTempDir();
    const res = await bootApp({ start: [], appDir: dir, healthPath: '/health' });
    expect(res).toEqual({ ok: false, error: 'empty start command' });
  });

  it('returns a spawn error when the binary does not exist', async () => {
    const dir = makeTempDir();
    const res = await bootApp({
      start: ['definitely-not-a-real-binary-testbotpro-xyz'],
      appDir: dir,
      healthPath: '/health',
      bootTimeoutMs: 2_000,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toMatch(/failed to spawn app/i);
    }
  });

  it('reports early exit when the process exits before printing TESTBOTPRO_PORT', async () => {
    const dir = makeTempDir();
    const res = await bootApp({
      start: [process.execPath, '-e', 'process.exit(42)'],
      appDir: dir,
      healthPath: '/health',
      bootTimeoutMs: 2_000,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('exited (code 42) before listening');
    }
  });

  it('times out and cleans up when TESTBOTPRO_PORT is never printed', async () => {
    const dir = makeTempDir();
    const res = await bootApp({
      start: [process.execPath, '-e', 'setInterval(() => {}, 1000)'],
      appDir: dir,
      healthPath: '/health',
      bootTimeoutMs: 250,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('TESTBOTPRO_PORT');
    }
  });

  it('times out when the health endpoint never returns 200', async () => {
    const dir = makeTempDir();
    const script = join(dir, 'unhealthy.mjs');
    writeFileSync(
      script,
      `import { createServer } from 'node:http';
const server = createServer((_req, res) => { res.statusCode = 503; res.end('not ready'); });
server.listen(0, '127.0.0.1', () => {
  console.log('TESTBOTPRO_PORT=' + server.address().port);
});
`,
    );

    const res = await bootApp({
      start: [process.execPath, script],
      appDir: dir,
      healthPath: '/health',
      bootTimeoutMs: 3_000,
      healthTimeoutMs: 350,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('did not become healthy at /health');
    }
  });

  it('boots a healthy server and stops it cleanly on teardown', async () => {
    const dir = makeTempDir();
    const script = join(dir, 'healthy.mjs');
    writeFileSync(
      script,
      `import { createServer } from 'node:http';
const server = createServer((req, res) => {
  if (req.url === '/health') {
    res.statusCode = 200;
    res.end(String(process.pid));
    return;
  }
  res.statusCode = 404;
  res.end();
});
server.listen(0, '127.0.0.1', () => {
  console.log('TESTBOTPRO_PORT=' + server.address().port);
});
`,
    );

    const res = await bootApp({
      start: [process.execPath, script],
      appDir: dir,
      healthPath: '/health',
      bootTimeoutMs: 5_000,
      healthTimeoutMs: 3_000,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const healthRes = await fetch(`${res.app.baseUrl}/health`);
    expect(healthRes.status).toBe(200);
    const pid = Number(await healthRes.text());
    expect(pid).toBeGreaterThan(0);

    await res.app.stop();

    // After stop(), the process should no longer be reachable.
    await expect(fetch(`${res.app.baseUrl}/health`)).rejects.toThrow();
  });

  it('falls back to SIGKILL when the child ignores SIGTERM', async () => {
    const dir = makeTempDir();
    const script = join(dir, 'ignore-sigterm.mjs');
    writeFileSync(
      script,
      `import { createServer } from 'node:http';
process.on('SIGTERM', () => {});
const server = createServer((req, res) => {
  if (req.url === '/health') {
    res.statusCode = 200;
    res.end(String(process.pid));
    return;
  }
  res.statusCode = 404;
  res.end();
});
server.listen(0, '127.0.0.1', () => {
  console.log('TESTBOTPRO_PORT=' + server.address().port);
});
`,
    );

    const res = await bootApp({
      start: [process.execPath, script],
      appDir: dir,
      healthPath: '/health',
      bootTimeoutMs: 5_000,
      healthTimeoutMs: 3_000,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const pid = Number(await (await fetch(`${res.app.baseUrl}/health`)).text());
    await res.app.stop();

    // Poll briefly for OS process reaping after SIGKILL.
    let alive = true;
    for (let i = 0; i < 20; i++) {
      try {
        process.kill(pid, 0);
        await new Promise((r) => setTimeout(r, 50));
      } catch {
        alive = false;
        break;
      }
    }
    expect(alive).toBe(false);
  }, 15_000);
});
