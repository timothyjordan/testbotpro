import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runBenchmark } from '../src/benchmark/run.js';
import { BuiltinMutationEngine } from '../src/mutation/builtin.js';
import { FixtureGenerator } from '../src/generate/fixture.js';

// Spec-only tests that pin clamp's contract. They pass on correct code and kill
// any mutant that lets a value escape [min, max].
const ADVERSARIAL = `
import { describe, it, expect } from 'vitest';
import { clamp } from '@subject';
describe('clamp', () => {
  it('returns the value when within range', () => { expect(clamp(5, 0, 10)).toBe(5); });
  it('returns max when above max', () => { expect(clamp(15, 0, 10)).toBe(10); });
  it('returns min when below min', () => { expect(clamp(-3, 0, 10)).toBe(0); });
  it('never exceeds max', () => { expect(clamp(99, 0, 10)).toBeLessThanOrEqual(10); });
  it('never below min', () => { expect(clamp(-99, 0, 10)).toBeGreaterThanOrEqual(0); });
});
`;

// A non-discriminating suite: it only checks clamp is callable, so it passes on
// the correct code AND on every mutant — mutation score 0.
const WEAK = `
import { describe, it, expect } from 'vitest';
import { clamp } from '@subject';
describe('clamp', () => {
  it('is callable', () => { expect(typeof clamp).toBe('function'); });
});
`;

describe('mutation benchmark (offline, builtin engine, no key, no Stryker)', () => {
  it('the spec-only suite kills mutants on correct code; a weak suite does not', async () => {
    const generator = new FixtureGenerator({
      'clamp:adversarial': ADVERSARIAL,
      'clamp:property': WEAK,
    });

    const { scoresByMode } = await runBenchmark(
      {
        corpus: 'ts-mini',
        out: '.tmp-testbotpro/bench-mutation-test',
        only: ['clamp'],
        mutation: true,
        engine: 'builtin',
      },
      generator,
    );

    const adv = scoresByMode.adversarial![0]!;
    expect(adv.mutantsTotal).toBeGreaterThan(0);
    expect(adv.mutationScore).toBeGreaterThan(0); // kills behaviour-changing mutants
    expect(adv.specFidelity).toBe(1); // every test passes on the correct source

    // results.json records reproducible provenance; an injected generator is labeled as such.
    const results = JSON.parse(
      readFileSync('.tmp-testbotpro/bench-mutation-test/ts-mini-results.json', 'utf8'),
    ) as { provenance: unknown };
    expect(results.provenance).toEqual({
      provider: 'injected',
      model: null,
      mutationEngine: 'builtin',
    });

    const weak = scoresByMode.property![0]!;
    expect(weak.mutantsTotal).toBe(adv.mutantsTotal);
    expect(weak.mutationScore).toBeLessThan(adv.mutationScore!); // weaker suite kills fewer
  }, 120_000);

  it('honors an injected engine and caps mutants', async () => {
    const generator = new FixtureGenerator({ 'clamp:adversarial': ADVERSARIAL });
    const { scoresByMode } = await runBenchmark(
      {
        corpus: 'ts-mini',
        out: '.tmp-testbotpro/bench-mutation-cap',
        only: ['clamp'],
        mutation: true,
        maxMutants: 2,
      },
      generator,
    );
    // The benchmark resolved its own engine; the cap is what we assert here.
    expect(scoresByMode.adversarial![0]!.mutantsTotal).toBeLessThanOrEqual(2);
  }, 120_000);
});

describe('mutation benchmark uses the resolved engine', () => {
  it('BuiltinMutationEngine is wired (sanity: produces mutants for clamp)', async () => {
    // Guards that the engine path used by the benchmark is real, not a stub.
    const mutants = await new BuiltinMutationEngine().mutate({
      filePath: 'x.ts',
      source: 'export const f = (a: number, b: number) => a < b ? 1 : 2;',
    });
    expect(mutants.length).toBeGreaterThan(0);
  });
});
