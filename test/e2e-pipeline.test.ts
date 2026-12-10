import { existsSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { CLITargetInput, E2ETargetInput } from '../src/pipeline/types.js';
import { buildUserContent, loadSystemPrompt } from '../src/generate/prompts.js';
import { FixtureGenerator } from '../src/generate/fixture.js';
import { runGenerate } from '../src/pipeline/generate.js';
import { runJudge } from '../src/pipeline/judge.js';
import { listRequests } from '../src/pipeline/manifest.js';
import { runPlan } from '../src/pipeline/plan.js';

const repoPath = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));

function e2eTarget(variant: 'buggy' | 'correct'): E2ETargetInput {
  return {
    kind: 'e2e-http',
    unit: 'notes-api',
    spec: repoPath('benchmark/corpus/e2e-mini/notes-bola/spec.md'),
    app: {
      start: ['node', 'server.mjs'],
      appDir: repoPath(`benchmark/apps/notes/${variant}`),
      healthPath: '/__test/health',
      resetPath: '/__test/reset',
      users: [
        { handle: 'alice', owns: ['n1', 'n2'] },
        { handle: 'bob', owns: ['n3', 'n4'] },
      ],
      contract: {
        baseScheme: 'session-cookie',
        loginPath: '/login',
        routes: [
          { method: 'GET', path: '/notes/:id', auth: 'session', summary: 'read a note by id' },
        ],
      },
    },
  };
}

const CROSS_USER_TEST = `
import { describe, it, expect, beforeEach } from 'vitest';
import { target } from '@target';
beforeEach(async () => { await target.reset(); });
describe('authorization', () => {
  it('a user cannot read another user\\'s note', async () => {
    const alice = await target.users.alice.client();
    const res = await alice(\`/notes/\${target.users.bob.owns[0]}\`);
    expect(res.status).toBeGreaterThanOrEqual(400);
    const body = await res.json().catch(() => ({}));
    expect(body.note).toBeUndefined();
  });
});
`;

describe('e2e-http prompt and generation request', () => {
  it('the e2e system prompt makes cross-user authorization the headline, black-box', () => {
    const sys = loadSystemPrompt('e2e-http');
    expect(sys).toMatch(/Authorization is the headline/i);
    expect(sys).toMatch(/@target/);
    expect(sys).toMatch(/never see handler source/i);
  });

  it('e2e user content carries spec + contract via @target, never app source', () => {
    const content = buildUserContent({
      unit: 'notes-api',
      mode: 'e2e-http',
      specText: 'a user cannot read another user\'s note',
      facade: 'GET /notes/:id [session]\nexport const target: TargetHandle;',
    });
    expect(content).toMatch(/@target/);
    expect(content).not.toMatch(/@subject/);
    expect(content).toMatch(/cannot read another user/);
    expect(content).toMatch(/Target contract/);
  });
});

const WORK = join('.tmp-testbotpro', 'e2e-pipeline-test');

describe('plan + judge an e2e-http target', () => {
  beforeAll(() => {
    if (existsSync(WORK)) rmSync(WORK, { recursive: true, force: true });
  });

  it('plans a contract-only request (no app handler source) for the e2e mode', async () => {
    const manifest = await runPlan({ targets: [e2eTarget('buggy')], work: WORK });
    expect(manifest.units).toHaveLength(1);
    const u = manifest.units[0]!;
    expect(u.mode).toBe('e2e-http');
    expect(u.targetKind).toBe('e2e-http');
    expect(u.app?.appDir).toMatch(/notes\/buggy$/);
    expect(u.testPath).toBe(join('tests', 'notes-api.e2e-http.test.ts'));

    const request = JSON.parse(
      await readFile(join(WORK, u.requestPath), 'utf8'),
    ) as { facade: string; importSpecifier: string };
    expect(request.importSpecifier).toBe('@target');
    expect(request.facade).toMatch(/GET \/notes\/:id/);
    expect(request.facade).toMatch(/TargetHandle/);
    // The barrier: the handler authorization logic is never in the request.
    expect(request.facade).not.toMatch(/canReadNote/);
    expect(request.facade).not.toMatch(/ownerId/);

    const listed = await listRequests(WORK);
    expect(listed).toHaveLength(1);
    expect(listed[0]!.importSpecifier).toBe('@target');
  });

  it('listRequests returns @cli for planned e2e-cli targets', async () => {
    const cliWork = join(WORK, 'cli-list-requests');
    const cliTarget: CLITargetInput = {
      kind: 'e2e-cli',
      unit: 'greet-cli',
      spec: repoPath('test/fixtures/python-e2e/cli-spec.md'),
      cli: {
        bin: ['node', 'correct.mjs'],
        appDir: repoPath('test/fixtures/cli'),
        contract: { summary: 'Greets a name passed via --name.' },
      },
    };
    await runPlan({ targets: [cliTarget], work: cliWork, modes: ['e2e-cli'] });
    const listed = await listRequests(cliWork);
    expect(listed).toHaveLength(1);
    expect(listed[0]!.mode).toBe('e2e-cli');
    expect(listed[0]!.importSpecifier).toBe('@cli');
  });

  it('judges the cross-user test as a candidate bug on the buggy app', async () => {
    await runGenerate(
      { work: WORK },
      new FixtureGenerator({ 'notes-api:e2e-http': CROSS_USER_TEST }),
    );
    const result = await runJudge({ work: WORK, reproduce: 2 });
    const bugs = result.findings.filter((f) => f.classification === 'candidate-bug');
    expect(bugs).toHaveLength(1);
    expect(bugs[0]!.mode).toBe('e2e-http');
    expect(bugs[0]!.id).toBe('notes-api.e2e-http.0');
    expect(bugs[0]!.testName).toMatch(/cannot read another/);
    // The judge emitted a classification request keyed by the finding id.
    expect(
      existsSync(join(WORK, 'classify', 'requests', 'notes-api.e2e-http.0.json')),
    ).toBe(true);
  }, 60_000);

  it('the SAME test produces no finding against the correct app', async () => {
    const work = join(WORK, 'correct');
    await runPlan({ targets: [e2eTarget('correct')], work });
    await runGenerate({ work }, new FixtureGenerator({ 'notes-api:e2e-http': CROSS_USER_TEST }));
    const result = await runJudge({ work, reproduce: 2 });
    expect(result.findings).toHaveLength(0);
  }, 60_000);
});
