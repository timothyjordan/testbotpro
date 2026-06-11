import { describe, expect, it } from 'vitest';
import { runBenchmark } from '../src/benchmark/run.js';
import { FixtureGenerator } from '../src/generate/fixture.js';

// A canned cross-user authorization test, exercised through the full e2e
// benchmark path (boot buggy + correct apps, reset between runs, score) with NO
// API key. The BOLA bug must be caught on the buggy app and absent on the
// correct one.
const E2E_TEST = `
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
  it('a user can read their own note', async () => {
    const alice = await target.users.alice.client();
    const res = await alice(\`/notes/\${target.users.alice.owns[0]}\`);
    expect(res.status).toBe(200);
  });
});
`;

describe('benchmark end-to-end (e2e-mini, the running-app BOLA demo)', () => {
  it('catches the authorization bug on the buggy app and clears the correct app', async () => {
    const generator = new FixtureGenerator({ 'notes-api:e2e-http': E2E_TEST });

    const { scoresByMode } = await runBenchmark(
      { corpus: 'e2e-mini', out: '.tmp-testbotpro/bench-e2e-test', reproduce: 2 },
      generator,
    );

    const e2e = scoresByMode['e2e-http']![0]!;
    expect(e2e.bugCaught).toBe(true); // the cross-user read fails on buggy...
    expect(e2e.bugCatchingTests.length).toBeGreaterThanOrEqual(1);
    expect(e2e.specFidelity).toBe(1); // ...and every test passes on the correct app
  }, 120_000);
});
