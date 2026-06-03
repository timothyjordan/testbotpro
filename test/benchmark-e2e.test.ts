import { describe, expect, it } from 'vitest';
import { runBenchmark } from '../src/benchmark/run.js';
import { FixtureGenerator } from '../src/generate/fixture.js';

// Real generated-test code for the `clamp` item, exercised through the full
// pipeline (façade generation + two-process execution on buggy AND correct +
// scoring) with NO API key. This is the thesis in miniature.

const ADVERSARIAL = `
import { describe, it, expect } from 'vitest';
import { clamp } from '@subject';
describe('clamp', () => {
  it('returns the value when within range', () => { expect(clamp(5, 0, 10)).toBe(5); });
  it('returns max when above max', () => { expect(clamp(15, 0, 10)).toBe(10); });
  it('never exceeds max', () => { expect(clamp(15, 0, 10)).toBeLessThanOrEqual(10); });
});
`;

// The baseline asserts the BUGGY behavior (clamp(15,0,10) === 15) because it kept
// only tests that passed against the implementation — the pathology.
const BASELINE = `
import { describe, it, expect } from 'vitest';
import { clamp } from '@subject';
describe('clamp', () => {
  it('keeps a value already in range', () => { expect(clamp(5, 0, 10)).toBe(5); });
  it('returns the input even above max (current behavior)', () => { expect(clamp(15, 0, 10)).toBe(15); });
});
`;

describe('benchmark end-to-end (offline, clamp only)', () => {
  it('adversarial catches the bug; baseline bakes it in', async () => {
    const generator = new FixtureGenerator({
      'clamp:adversarial': ADVERSARIAL,
      'clamp:baseline': BASELINE,
    });

    const { scoresByMode, markdown } = await runBenchmark(
      { corpus: 'ts-mini', out: '.tmp-testbotpro/bench-test', only: ['clamp'], reproduce: 2 },
      generator,
    );

    const adv = scoresByMode.adversarial![0]!;
    expect(adv.bugCaught).toBe(true);
    expect(adv.bugCatchingTests.length).toBeGreaterThanOrEqual(1);
    expect(adv.specFidelity).toBe(1); // every adversarial test passes on correct code

    const base = scoresByMode.baseline![0]!;
    expect(base.bugCaught).toBe(false); // never fails on buggy -> never catches it
    expect(base.specFidelity).toBeLessThan(1); // a test encodes the bug, fails on correct

    expect(markdown).toMatch(/Thesis/);
  }, 60_000);
});
