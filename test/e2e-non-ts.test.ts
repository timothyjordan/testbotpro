import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { runJudge } from '../src/pipeline/judge.js';
import { runPlan } from '../src/pipeline/plan.js';
import type { CLITargetInput, E2ETargetInput } from '../src/pipeline/types.js';

const fixtureDir = fileURLToPath(new URL('./fixtures/python-e2e', import.meta.url));
const pythonAvailable = spawnSync('python3', ['--version'], { stdio: 'ignore' }).status === 0;

const WORK_HTTP = join('.tmp-testbotpro', 'e2e-non-ts-http');
const WORK_CLI = join('.tmp-testbotpro', 'e2e-non-ts-cli');

const HTTP_TEST = `
import { describe, it, expect, beforeEach } from 'vitest';
import { target } from '@target';

beforeEach(async () => { await target.reset(); });

describe('python-notes-api', () => {
  it('returns the authenticated handle on GET /me', async () => {
    const alice = await target.users.alice.client();
    const res = await alice('/me');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.handle).toBe('alice');
  });

  it('forbids reading another user note via GET /notes/:id', async () => {
    const alice = await target.users.alice.client();
    const res = await alice(\`/notes/\${target.users.bob.owns[0]}\`);
    expect(res.status).toBeGreaterThanOrEqual(400);
  });
});
`;

const CLI_TEST = `
import { describe, it, expect } from 'vitest';
import { cli } from '@cli';

describe('python-demo-cli', () => {
  it('greets a name and exits 0', async () => {
    const { code, stdout } = await cli.run(['greet', 'Ada']);
    expect(code).toBe(0);
    expect(stdout.trim()).toBe('Hello, Ada!');
  });

  it('rejects unknown flags with a non-zero exit code', async () => {
    const { code } = await cli.run(['--bogus']);
    expect(code).not.toBe(0);
  });
});
`;

describe.runIf(pythonAvailable)('language-agnostic E2E against Python stdlib fixtures', () => {
  beforeAll(() => {
    for (const dir of [WORK_HTTP, WORK_CLI]) {
      if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runs e2e-http plan + judge against a Python http.server and catches an IDOR bug', async () => {
    const target: E2ETargetInput = {
      kind: 'e2e-http',
      unit: 'python-notes-api',
      spec: join(fixtureDir, 'http-spec.md'),
      app: {
        start: ['python3', 'server.py'],
        appDir: fixtureDir,
        healthPath: '/health',
        resetPath: '/reset',
        users: [
          { handle: 'alice', owns: ['note-alice'] },
          { handle: 'bob', owns: ['note-bob'] },
        ],
        contract: {
          baseScheme: 'session-cookie',
          loginPath: '/login',
          routes: [
            { method: 'GET', path: '/me', auth: 'session', summary: 'return current user handle' },
            { method: 'GET', path: '/notes/:id', auth: 'session', summary: 'read a note by id' },
          ],
        },
      },
    };

    const manifest = await runPlan({ targets: [target], work: WORK_HTTP, modes: ['e2e-http'] });
    expect(manifest.units).toHaveLength(1);
    const u = manifest.units[0]!;
    await writeFile(join(WORK_HTTP, u.testPath), HTTP_TEST, 'utf8');

    const judged = await runJudge({ work: WORK_HTTP, reproduce: 2 });
    expect(judged.units[0]?.testsPresent).toBe(true);
    expect(judged.findings).toHaveLength(1);
    expect(judged.findings[0]).toMatchObject({
      unit: 'python-notes-api',
      classification: 'candidate-bug',
      failedRuns: 2,
      totalRuns: 2,
      confidence: 1,
    });
    expect(judged.findings[0]?.testName).toMatch(/forbids reading another user note/);
  }, 60_000);

  it('runs e2e-cli plan + judge against a Python CLI script and catches an exit-code bug', async () => {
    const target: CLITargetInput = {
      kind: 'e2e-cli',
      unit: 'python-demo-cli',
      spec: join(fixtureDir, 'cli-spec.md'),
      cli: {
        bin: ['python3', 'cli.py'],
        appDir: fixtureDir,
        contract: {
          summary: 'Demo Python CLI that greets a name or prints its version.',
          usage: ['greet <name>', '--version'],
        },
      },
    };

    const manifest = await runPlan({ targets: [target], work: WORK_CLI, modes: ['e2e-cli'] });
    expect(manifest.units).toHaveLength(1);
    const u = manifest.units[0]!;
    await writeFile(join(WORK_CLI, u.testPath), CLI_TEST, 'utf8');

    const judged = await runJudge({ work: WORK_CLI, reproduce: 2 });
    expect(judged.units[0]?.testsPresent).toBe(true);
    expect(judged.findings).toHaveLength(1);
    expect(judged.findings[0]).toMatchObject({
      unit: 'python-demo-cli',
      classification: 'candidate-bug',
      failedRuns: 2,
      totalRuns: 2,
      confidence: 1,
    });
    expect(judged.findings[0]?.testName).toMatch(/rejects unknown flags/);
  }, 60_000);
});
