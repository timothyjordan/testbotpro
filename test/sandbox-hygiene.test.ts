import { chmod, lstat, mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { constants as osConstants, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { bootApp } from '../src/e2e/appProcess.js';
import type { CLITargetSpec } from '../src/e2e/cliContract.js';
import { renderCliHelper } from '../src/e2e/cliHelper.js';
import type { E2ETargetSpec } from '../src/e2e/contract.js';
import { renderTargetHelper } from '../src/e2e/targetHelper.js';
import { resetState, resolveSameOriginUrl } from '../src/e2e/url.js';
import { CommandGenerator } from '../src/generate/providers/command.js';
import { OpenAIGenerator } from '../src/generate/providers/openai.js';
import { readProviderSpecFromEnv, resolveProvider } from '../src/generate/providers/resolve.js';
import { runGeneratedTest } from '../src/sandbox/execute.js';
import { runGeneratedCLITest } from '../src/sandbox/executeCLI.js';
import { runGeneratedE2ETest } from '../src/sandbox/executeE2E.js';
import {
  buildSandboxEnv,
  DEFAULT_SANDBOX_RUN_TIMEOUT_MS,
  exitCodeFromClose,
  resolveRunTimeoutMs,
  resolveSandboxBaseDir,
} from '../src/sandbox/processUtils.js';

const SUBJECT = fileURLToPath(new URL('./fixtures/sample-clamp.ts', import.meta.url));
const NOTES_CORRECT_DIR = fileURLToPath(new URL('../benchmark/apps/notes/correct', import.meta.url));

const tempDirsToClean: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirsToClean.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirsToClean.length > 0) {
    const dir = tempDirsToClean.pop()!;
    await chmod(dir, 0o755).catch(() => {});
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

describe('AUD-010: sandbox env allowlist, subprocess timeouts, and cleanup hooks', () => {
  it('buildSandboxEnv forwards only allowlisted vars plus explicit overrides', () => {
    const fakeHostEnv: NodeJS.ProcessEnv = {
      PATH: '/usr/bin',
      HOME: '/home/tester',
      LANG: 'en_US.UTF-8',
      ANTHROPIC_API_KEY: 'sk-ant-secret',
      OPENAI_API_KEY: 'sk-openai-secret',
      GITHUB_TOKEN: 'ghp_secret',
      VITEST_WORKER_ID: '3',
    };
    const env = buildSandboxEnv({ TESTBOTPRO_E2E: '1', CUSTOM_FLAG: 'yes' }, fakeHostEnv);
    expect(env.PATH).toBe('/usr/bin');
    expect(env.HOME).toBe('/home/tester');
    expect(env.LANG).toBe('en_US.UTF-8');
    expect(env.CI).toBe('true');
    expect(env.NO_COLOR).toBe('1');
    expect(env.TESTBOTPRO_E2E).toBe('1');
    expect(env.CUSTOM_FLAG).toBe('yes');
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.GITHUB_TOKEN).toBeUndefined();
    expect(env.VITEST_WORKER_ID).toBeUndefined();
  });

  it('does not leak host secrets into runGeneratedTest child process', async () => {
    const prevKey = process.env.ANTHROPIC_API_KEY;
    const prevToken = process.env.GITHUB_TOKEN;
    process.env.ANTHROPIC_API_KEY = 'secret-anthropic-value';
    process.env.GITHUB_TOKEN = 'secret-github-value';
    try {
      const testCode = `
        import { describe, it, expect } from 'vitest';
        import { clamp } from '@subject';
        describe('env isolation', () => {
          it('hides host secrets from sandboxed vitest while forwarding explicit env', () => {
            expect(clamp(5, 0, 10)).toBe(5);
            expect(process.env.ANTHROPIC_API_KEY).toBeUndefined();
            expect(process.env.GITHUB_TOKEN).toBeUndefined();
            expect(process.env.UNIT_EXPLICIT_VAR).toBe('allowed-unit');
          });
        });
      `;
      const result = await runGeneratedTest({
        testCode,
        subjectPath: SUBJECT,
        env: { UNIT_EXPLICIT_VAR: 'allowed-unit' },
      });
      expect(result.ran).toBe(true);
      expect(result.cases).toHaveLength(1);
      expect(result.cases[0]?.status).toBe('passed');
    } finally {
      if (prevKey === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = prevKey;
      if (prevToken === undefined) delete process.env.GITHUB_TOKEN;
      else process.env.GITHUB_TOKEN = prevToken;
    }
  }, 30_000);

  it('enforces timeoutMs in runGeneratedTest on a hanging test', async () => {
    const testCode = `
      import { describe, it } from 'vitest';
      import '@subject';
      describe('hang', () => {
        it('never finishes', async () => {
          await new Promise(() => {});
        }, 60_000);
      });
    `;
    const result = await runGeneratedTest({
      testCode,
      subjectPath: SUBJECT,
      timeoutMs: 1_500,
    });
    expect(result.ran).toBe(false);
    expect(result.error).toMatch(/timed out/i);
  }, 20_000);

  it('resolveRunTimeoutMs honors explicit value, TESTBOTPRO_RUN_TIMEOUT_MS, and 300s default', () => {
    expect(resolveRunTimeoutMs(5_000, { TESTBOTPRO_RUN_TIMEOUT_MS: '60000' })).toBe(5_000);
    expect(resolveRunTimeoutMs(undefined, { TESTBOTPRO_RUN_TIMEOUT_MS: '600000' })).toBe(600_000);
    expect(resolveRunTimeoutMs(undefined, { TESTBOTPRO_RUN_TIMEOUT_MS: '0' })).toBe(
      DEFAULT_SANDBOX_RUN_TIMEOUT_MS,
    );
    expect(resolveRunTimeoutMs(undefined, {})).toBe(DEFAULT_SANDBOX_RUN_TIMEOUT_MS);
  });

  it('enforces timeoutMs in CommandGenerator default runner', async () => {
    const gen = new CommandGenerator({
      command: `${JSON.stringify(process.execPath)} -e "setTimeout(() => {}, 60000)"`,
      timeoutMs: 300,
    });
    await expect(gen.complete('sys', 'user')).rejects.toThrow(/timed out/i);
  }, 15_000);

  it('cleans up SIGINT/SIGTERM hooks when bootApp stops', async () => {
    const beforeSigint = process.listenerCount('SIGINT');
    const beforeSigterm = process.listenerCount('SIGTERM');
    const boot = await bootApp({
      start: [process.execPath, 'server.mjs'],
      appDir: NOTES_CORRECT_DIR,
      healthPath: '/__test/health',
    });
    expect(boot.ok).toBe(true);
    if (!boot.ok) return;
    expect(process.listenerCount('SIGINT')).toBeGreaterThanOrEqual(beforeSigint + 1);
    expect(process.listenerCount('SIGTERM')).toBeGreaterThanOrEqual(beforeSigterm + 1);

    await boot.app.stop();
    expect(process.listenerCount('SIGINT')).toBe(beforeSigint);
    expect(process.listenerCount('SIGTERM')).toBe(beforeSigterm);
  }, 20_000);
});

describe('AUD-015: subprocess stdin EOF, EPIPE safety, and signal exit codes', () => {
  it('exitCodeFromClose maps signal termination to non-zero POSIX code', () => {
    expect(exitCodeFromClose(0, null)).toBe(0);
    expect(exitCodeFromClose(2, null)).toBe(2);
    expect(exitCodeFromClose(null, 'SIGKILL')).toBe(128 + osConstants.signals.SIGKILL);
    expect(exitCodeFromClose(null, 'SIGTERM')).toBe(128 + osConstants.signals.SIGTERM);
    expect(exitCodeFromClose(null, null)).toBe(1);
  });

  it('cliHelper closes stdin when input is omitted, handles EPIPE, signal exits, and timeout', async () => {
    const target: CLITargetSpec = {
      bin: [process.execPath, '-e', 'eval(process.argv[1])'],
      appDir: process.cwd(),
      env: { CLI_EXPLICIT_VAR: 'allowed' },
      contract: { summary: 'test node runner' },
    };

    const prevSecret = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = 'secret-should-not-leak';
    try {
      const testCode = `
        import { describe, it, expect } from 'vitest';
        import { cli } from '@cli';

        describe('cliHelper hygiene', () => {
          it('closes stdin immediately when input is omitted', async () => {
            const script = 'let data = ""; process.stdin.on("data", c => data += c); process.stdin.on("end", () => { process.stdout.write("EOF:" + data.length); });';
            const res = await cli.run([script], { timeoutMs: 5000 });
            expect(res.code).toBe(0);
            expect(res.stdout).toBe('EOF:0');
          });

          it('handles EPIPE when child exits without reading large stdin', async () => {
            const res = await cli.run(['process.exit(0)'], {
              input: 'x'.repeat(256 * 1024),
              timeoutMs: 5000,
            });
            expect(res.code).toBe(0);
          });

          it('maps signal-terminated child to a non-zero exit code', async () => {
            const res = await cli.run(['process.kill(process.pid, "SIGKILL")'], { timeoutMs: 5000 });
            expect(res.code).not.toBe(0);
            expect(res.code).toBeGreaterThanOrEqual(128);
          });

          it('enforces timeoutMs on a hanging CLI process', async () => {
            const res = await cli.run(['setTimeout(() => {}, 60000)'], { timeoutMs: 300 });
            expect(res.code).toBe(124);
            expect(res.stderr).toMatch(/timed out/i);
          });

          it('isolates env to allowlist plus target.env and opts.env', async () => {
            const script = 'process.stdout.write(JSON.stringify({ secret: process.env.OPENAI_API_KEY ?? null, target: process.env.CLI_EXPLICIT_VAR ?? null, opt: process.env.OPT_VAR ?? null }))';
            const res = await cli.run([script], { env: { OPT_VAR: 'from-opt' } });
            expect(res.code).toBe(0);
            expect(JSON.parse(res.stdout)).toEqual({
              secret: null,
              target: 'allowed',
              opt: 'from-opt',
            });
          });
        });
      `;
      const runs = await runGeneratedCLITest({ testCode, target, reproduce: 1 });
      expect(runs).toHaveLength(1);
      expect(runs[0]?.ran).toBe(true);
      expect(runs[0]?.cases).toHaveLength(5);
      for (const c of runs[0]!.cases) {
        expect(c.status, c.failureMessage).toBe('passed');
      }
    } finally {
      if (prevSecret === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevSecret;
    }
  }, 45_000);

  it('CommandGenerator default runner maps signal termination to non-zero and survives EPIPE', async () => {
    const killedGen = new CommandGenerator({
      command: `${JSON.stringify(process.execPath)} -e "process.kill(process.pid, 'SIGKILL')"`,
    });
    await expect(killedGen.complete('sys', 'user')).rejects.toThrow(/exited (1[2-9]\d|[1-9]\d*)/);

    const epipeGen = new CommandGenerator({
      command: `${JSON.stringify(process.execPath)} -e "process.stdout.write('ok'); process.exit(0)"`,
    });
    const out = await epipeGen.complete('sys', 'x'.repeat(256 * 1024));
    expect(out).toBe('ok');
  }, 20_000);
});

describe('AUD-016: temp directory cleanup and unwritable baseDir fallback', () => {
  it('cleans up workDir in runGeneratedTest and runGeneratedE2ETest', async () => {
    const baseDir = await makeTempDir('tbp-base-cleanup-');
    const unitRes = await runGeneratedTest({
      testCode: `import { it, expect } from 'vitest'; import { clamp } from '@subject'; it('ok', () => expect(clamp(1, 0, 2)).toBe(1));`,
      subjectPath: SUBJECT,
      baseDir,
    });
    expect(unitRes.ran).toBe(true);
    expect(await readdir(baseDir)).toEqual([]);

    const brokenTarget: E2ETargetSpec = {
      start: [process.execPath, 'does-not-exist.mjs'],
      appDir: NOTES_CORRECT_DIR,
      healthPath: '/__test/health',
      resetPath: '/__test/reset',
      users: [],
      contract: { baseScheme: 'session-cookie', loginPath: '/login', routes: [] },
    };
    const e2eRuns = await runGeneratedE2ETest({
      testCode: '',
      target: brokenTarget,
      reproduce: 1,
      baseDir,
    });
    expect(e2eRuns[0]?.ran).toBe(false);
    expect(await readdir(baseDir)).toEqual([]);
  }, 30_000);

  it('cleans up cliHelper tempRoot and ephemeral run() cwd directories', async () => {
    const baseDir = await makeTempDir('tbp-cli-cleanup-');
    const target: CLITargetSpec = {
      bin: [process.execPath, '-e', 'process.stdout.write(process.cwd())'],
      appDir: process.cwd(),
      contract: { summary: 'prints cwd' },
    };
    const testCode = `
      import { existsSync, realpathSync } from 'node:fs';
      import { tmpdir } from 'node:os';
      import { describe, it, expect } from 'vitest';
      import { cli } from '@cli';
      describe('cwd cleanup', () => {
        it('runs in an isolated tmpdir outside the project and removes ephemeral cwd after run()', async () => {
          const res = await cli.run([]);
          expect(res.code).toBe(0);
          const runCwd = res.stdout.trim();
          expect(runCwd.startsWith(realpathSync(tmpdir()))).toBe(true);
          expect(existsSync(runCwd)).toBe(false);
          const d = await cli.tempDir();
          expect(realpathSync(d).startsWith(realpathSync(tmpdir()))).toBe(true);
          expect(existsSync(d)).toBe(true);
        });
      });
    `;
    const runs = await runGeneratedCLITest({ testCode, target, reproduce: 1, baseDir });
    expect(runs[0]?.ran).toBe(true);
    expect(runs[0]?.cases[0]?.status).toBe('passed');
    expect(await readdir(baseDir)).toEqual([]);
  }, 30_000);

  it('resolveSandboxBaseDir falls back to a private 0700 mkdtemp dir when projectRoot is read-only', async () => {
    const readOnlyRoot = await makeTempDir('tbp-ro-root-');
    await chmod(readOnlyRoot, 0o555);
    const resolved = await resolveSandboxBaseDir(undefined, readOnlyRoot);
    if (process.getuid?.() !== 0) {
      expect(resolved).not.toBe(join(tmpdir(), 'testbotpro-sandbox'));
      expect(resolved.startsWith(join(tmpdir(), 'testbotpro-sandbox-'))).toBe(true);
      const st = await lstat(resolved);
      expect(st.isDirectory()).toBe(true);
      expect(st.isSymbolicLink()).toBe(false);
      if (process.platform !== 'win32') {
        expect(st.mode & 0o077).toBe(0);
      }
    }
  });

  it('renderCliHelper includes tempRoot when provided', () => {
    const src = renderCliHelper(
      { bin: ['node', 'cli.mjs'], appDir: '/app', contract: { summary: 'x' } },
      { tempRoot: '/work/cli-tmp' },
    );
    expect(src).toContain('/work/cli-tmp');
  });
});

describe('AUD-026: same-origin URL enforcement and Headers merging', () => {
  it('resolveSameOriginUrl accepts same-origin paths and rejects authority confusion', () => {
    const base = 'http://127.0.0.1:4321';
    expect(resolveSameOriginUrl(base, '/notes/1')).toBe('http://127.0.0.1:4321/notes/1');
    expect(resolveSameOriginUrl(base, '/notes?a=1#top')).toBe('http://127.0.0.1:4321/notes?a=1#top');

    expect(() => resolveSameOriginUrl(base, 'http://evil.example/x')).toThrow(/single '\/'/);
    expect(() => resolveSameOriginUrl(base, '//evil.example/x')).toThrow(/single '\/'/);
    expect(() => resolveSameOriginUrl(base, '/\\evil.example/x')).toThrow(/cross-origin/);
    expect(() => resolveSameOriginUrl(base, '@evil.example/x')).toThrow(/single '\/'/);
    expect(() => resolveSameOriginUrl(base, 'notes/1')).toThrow(/single '\/'/);
  });

  it('bootApp rejects cross-origin healthPath', async () => {
    const boot = await bootApp({
      start: [process.execPath, 'server.mjs'],
      appDir: NOTES_CORRECT_DIR,
      healthPath: '//evil.example/health',
    });
    expect(boot.ok).toBe(false);
    if (!boot.ok) {
      expect(boot.error).toMatch(/single '\/'/);
    }
  }, 15_000);

  it('renderTargetHelper merges Headers instances and rejects cross-origin client paths', async () => {
    const server = createServer((req, res) => {
      if (req.url === '/login') {
        res.writeHead(200, { 'set-cookie': 'sid=abc123; HttpOnly', 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (req.url === '/echo' || req.url === '//echo') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            url: req.url,
            cookie: req.headers.cookie,
            custom: req.headers['x-custom'],
          }),
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const targetSpec: E2ETargetSpec = {
        start: ['node', 'noop'],
        appDir: process.cwd(),
        healthPath: '/health',
        resetPath: '/reset',
        users: [{ handle: 'alice', owns: [] }],
        contract: { baseScheme: 'session-cookie', loginPath: '/login', routes: [] },
      };
      const helperSrc = renderTargetHelper(baseUrl, targetSpec);
      const dataUrl = `data:text/javascript;base64,${Buffer.from(helperSrc, 'utf8').toString('base64')}`;
      const mod = (await import(dataUrl)) as {
        target: {
          users: {
            alice: { client: () => Promise<(p: string, init?: RequestInit) => Promise<Response>> };
          };
        };
      };
      const alice = await mod.target.users.alice.client();

      const res = await alice('/echo', { headers: new Headers({ 'x-custom': 'preserved' }) });
      const body = (await res.json()) as { url: string; cookie: string; custom: string };
      expect(body.cookie).toBe('sid=abc123');
      expect(body.custom).toBe('preserved');

      // Same-origin double-slash path normalization probe stays on target host.
      const doubleSlashRes = await alice('//echo');
      const doubleSlashBody = (await doubleSlashRes.json()) as { url: string; cookie: string };
      expect(doubleSlashBody.url).toBe('//echo');
      expect(doubleSlashBody.cookie).toBe('sid=abc123');

      await expect(alice('http://evil.example/steal')).rejects.toThrow(/must start with '\/'/);
      await expect(alice('@evil.example/steal')).rejects.toThrow(/must start with '\/'/);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

describe('AUD-028: OpenAIGenerator timeout and resetState error surfacing', () => {
  it('OpenAIGenerator passes an AbortSignal that triggers on timeoutMs', async () => {
    let capturedSignal: AbortSignal | undefined;
    const slowFetch = (async (_url: string, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined;
      return await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      });
    }) as unknown as typeof fetch;

    const gen = new OpenAIGenerator({
      model: 'm',
      baseUrl: 'https://example.com/v1',
      timeoutMs: 50,
      fetchImpl: slowFetch,
    });
    await expect(gen.complete('sys', 'user')).rejects.toThrow();
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(true);
  });

  it('resetState returns structured errors on non-2xx responses and timeouts', async () => {
    const server = createServer((req, res) => {
      if (req.url === '/fail') {
        res.writeHead(500);
        res.end('boom');
        return;
      }
      if (req.url === '/slow') {
        // intentionally never respond
        return;
      }
      res.writeHead(204);
      res.end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    try {
      const ok = await resetState(`${base}/ok`);
      expect(ok).toEqual({ ok: true });

      const fail = await resetState(`${base}/fail`);
      expect(fail.ok).toBe(false);
      if (!fail.ok) expect(fail.error).toMatch(/HTTP 500/);

      const timedOut = await resetState(`${base}/slow`, 100);
      expect(timedOut.ok).toBe(false);
      if (!timedOut.ok) expect(timedOut.error).toMatch(/reset endpoint failed/);
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  it('runGeneratedE2ETest surfaces reset endpoint failure as a non-result', async () => {
    const targetSpec: E2ETargetSpec = {
      start: [process.execPath, 'server.mjs'],
      appDir: NOTES_CORRECT_DIR,
      healthPath: '/__test/health',
      resetPath: '/does-not-exist-reset',
      users: [{ handle: 'alice', owns: ['n1'] }],
      contract: { baseScheme: 'session-cookie', loginPath: '/login', routes: [] },
    };
    const runs = await runGeneratedE2ETest({
      testCode: `import { it, expect } from 'vitest'; it('x', () => expect(true).toBe(true));`,
      target: targetSpec,
      reproduce: 1,
    });
    expect(runs).toHaveLength(1);
    expect(runs[0]?.ran).toBe(false);
    expect(runs[0]?.cases).toEqual([]);
    expect(runs[0]?.error).toMatch(/reset endpoint returned HTTP 4\d\d/);
  }, 20_000);

  it('readProviderSpecFromEnv and resolveProvider forward TESTBOTPRO_GEN_TIMEOUT_MS', async () => {
    expect(readProviderSpecFromEnv({ TESTBOTPRO_GEN_TIMEOUT_MS: '300000' }).timeoutMs).toBe(300_000);
    expect(readProviderSpecFromEnv({ TESTBOTPRO_GEN_TIMEOUT_MS: '0' }).timeoutMs).toBeUndefined();
    expect(readProviderSpecFromEnv({ TESTBOTPRO_GEN_TIMEOUT_MS: 'abc' }).timeoutMs).toBeUndefined();

    const gen = resolveProvider({
      id: 'command',
      command: `${JSON.stringify(process.execPath)} -e "setTimeout(() => {}, 60000)"`,
      timeoutMs: 250,
    });
    await expect(gen.complete('sys', 'user')).rejects.toThrow(/timed out after 250ms/i);
  }, 15_000);
});
