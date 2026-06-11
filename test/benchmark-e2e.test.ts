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

// A seeded fast-check property encoding the spec's range invariant — fails on
// the buggy impl (values above max escape), passes on the correct one.
const PROPERTY = `
import { describe, it } from 'vitest';
import * as fc from 'fast-check';
import { clamp } from '@subject';
describe('clamp properties', () => {
  it('result always lies within [min, max]', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -100, max: 100 }),
        fc.integer({ min: -50, max: 50 }),
        fc.integer({ min: -50, max: 50 }),
        (v, a, b) => {
          const min = Math.min(a, b);
          const max = Math.max(a, b);
          const r = clamp(v, min, max);
          return r >= min && r <= max;
        },
      ),
      { seed: 42, numRuns: 50 },
    );
  });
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
  it('adversarial and property catch the bug; baseline bakes it in', async () => {
    const generator = new FixtureGenerator({
      'clamp:adversarial': ADVERSARIAL,
      'clamp:property': PROPERTY,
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

    const prop = scoresByMode.property![0]!;
    expect(prop.bugCaught).toBe(true); // the range invariant fails on buggy...
    expect(prop.specFidelity).toBe(1); // ...and holds on correct

    const base = scoresByMode.baseline![0]!;
    expect(base.bugCaught).toBe(false); // never fails on buggy -> never catches it
    expect(base.specFidelity).toBeLessThan(1); // a test encodes the bug, fails on correct

    expect(markdown).toMatch(/Thesis/);
  }, 60_000);
});
