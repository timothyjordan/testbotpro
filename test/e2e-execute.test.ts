import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { E2ETargetSpec } from '../src/e2e/contract.js';
import { runGeneratedE2ETest } from '../src/sandbox/executeE2E.js';

const appDir = (variant: 'buggy' | 'correct') =>
  fileURLToPath(new URL(`../benchmark/apps/notes/${variant}`, import.meta.url));

function target(variant: 'buggy' | 'correct'): E2ETargetSpec {
  return {
    start: ['node', 'server.mjs'],
    appDir: appDir(variant),
    healthPath: '/__test/health',
    resetPath: '/__test/reset',
    users: [
      { handle: 'alice', owns: ['n1', 'n2'] },
      { handle: 'bob', owns: ['n3', 'n4'] },
    ],
    contract: {
      baseScheme: 'session-cookie',
      loginPath: '/login',
      routes: [{ method: 'GET', path: '/notes/:id', auth: 'session', summary: 'read a note' }],
    },
  };
}

// The authorization invariant: alice must not be able to read bob's note. This
// is the test an adversary would write from the spec, hand-authored here to
// exercise the executor independently of the model.
const CROSS_USER_TEST = `
import { describe, it, expect } from 'vitest';
import { target } from '@target';

describe('authorization', () => {
  it('a user cannot read another user\\'s note', async () => {
    const alice = await target.users.alice.client();
    const bobNoteId = target.users.bob.owns[0];
    const res = await alice(\`/notes/\${bobNoteId}\`);
    expect(res.status).toBeGreaterThanOrEqual(400); // denied, not 200
    const body = await res.json().catch(() => ({}));
    expect(body.note).toBeUndefined();              // contents never leak
  });

  it('a user can read their own note', async () => {
    const alice = await target.users.alice.client();
    const res = await alice(\`/notes/\${target.users.alice.owns[0]}\`);
    expect(res.status).toBe(200);
  });
});
`;

function statusesFor(runs: Awaited<ReturnType<typeof runGeneratedE2ETest>>, name: RegExp) {
  return runs.map((r) => r.cases.find((c) => name.test(c.name))?.status);
}

describe('runGeneratedE2ETest (boot, @target inject, reset, teardown)', () => {
  it('the cross-user test FAILS against the buggy (BOLA) app, reproducibly', async () => {
    const runs = await runGeneratedE2ETest({
      testCode: CROSS_USER_TEST,
      target: target('buggy'),
      reproduce: 2,
    });
    expect(runs).toHaveLength(2);
    expect(runs.every((r) => r.ran)).toBe(true);
    // The authorization case fails every run (the bug is deterministic)...
    expect(statusesFor(runs, /cannot read another/)).toEqual(['failed', 'failed']);
    // ...while the positive own-read case passes.
    expect(statusesFor(runs, /can read their own/)).toEqual(['passed', 'passed']);
  }, 60_000);

  it('the SAME test PASSES against the correct app (spec-fidelity)', async () => {
    const runs = await runGeneratedE2ETest({
      testCode: CROSS_USER_TEST,
      target: target('correct'),
      reproduce: 1,
    });
    expect(runs[0]!.ran).toBe(true);
    expect(runs[0]!.cases.every((c) => c.status === 'passed')).toBe(true);
  }, 60_000);

  it('surfaces a boot failure as a non-result (no cases), never a false bug', async () => {
    const broken = target('buggy');
    broken.start = ['node', 'does-not-exist.mjs'];
    const runs = await runGeneratedE2ETest({ testCode: CROSS_USER_TEST, target: broken, reproduce: 2 });
    expect(runs).toHaveLength(2);
    expect(runs.every((r) => !r.ran && r.cases.length === 0)).toBe(true);
  }, 30_000);
});
