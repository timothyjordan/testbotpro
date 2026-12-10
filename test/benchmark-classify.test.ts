import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runBenchmark } from '../src/benchmark/run.js';
import { FixtureClassifier } from '../src/classify/fixture.js';
import { FixtureGenerator } from '../src/generate/fixture.js';

// clamp's spec (benchmark/corpus/ts-mini/clamp/spec.md) claims, by id:
//   clamp-1 "return the value unchanged when it is within [min, max]"
//   clamp-2 "return min when the value is below min"
//   clamp-3 "return max when the value is above max"
//   clamp-4 "never return a value greater than max"
//   clamp-5 "never return a value less than min"
// buggy.ts never enforces the upper bound; correct.ts does.
const ADVERSARIAL = `
import { describe, it, expect } from 'vitest';
import { clamp } from '@subject';
describe('clamp', () => {
  it('returns the value in range', () => { expect(clamp(5, 0, 10)).toBe(5); });
  it('returns max when above max', () => { expect(clamp(15, 0, 10)).toBe(10); });
  it('always returns 999', () => { expect(clamp(5, 0, 10)).toBe(999); });
});
`;

// A verdict that correctly labels the true spec-violation and correctly
// demotes the wrong test.
const CORRECT_VIOLATION_VERDICT = JSON.stringify({
  findingId: 'clamp.adversarial.0',
  classification: 'spec-violation',
  violatedClaimId: 'clamp-3',
  rationale: 'The buggy impl returns the value unchanged above max; the spec requires max.',
  confidence: 0.95,
});
const CORRECT_WRONG_TEST_VERDICT = JSON.stringify({
  findingId: 'clamp.adversarial.1',
  classification: 'test-wrong',
  violatedClaimId: null,
  rationale: 'Nothing in the spec supports returning 999; the test asserts an arbitrary value.',
  confidence: 0.9,
});
// A verdict that WRONGLY labels the wrong test as a real spec-violation.
const WRONG_WRONG_TEST_VERDICT = JSON.stringify({
  findingId: 'clamp.adversarial.1',
  classification: 'spec-violation',
  violatedClaimId: 'clamp-3',
  rationale: '(a mistaken verdict, for the false-block test)',
  confidence: 0.95,
});

describe('classifier-precision benchmark (offline, fixture classifier, no key)', () => {
  it('scores precision against ground truth when the classifier gets both findings right', async () => {
    const generator = new FixtureGenerator({ 'clamp:adversarial': ADVERSARIAL });
    const classifier = new FixtureClassifier({
      'clamp.adversarial.0': CORRECT_VIOLATION_VERDICT,
      'clamp.adversarial.1': CORRECT_WRONG_TEST_VERDICT,
    });

    const { classifierPrecision, markdown } = await runBenchmark(
      {
        corpus: 'ts-mini',
        out: '.tmp-testbotpro/bench-classify-correct',
        only: ['clamp'],
        classify: true,
      },
      generator,
      classifier,
    );

    const adv = classifierPrecision!.find((s) => s.mode === 'adversarial')!;
    expect(adv.groundTruthViolations).toBe(1);
    expect(adv.precision).toBe(1); // the true violation was labeled spec-violation
    expect(adv.groundTruthWrongTests).toBe(1);
    expect(adv.falseBlockRate).toBe(0); // test-wrong at confidence 0.2 never gates
    expect(markdown).toMatch(/classifier-precision benchmark/);

    const results = JSON.parse(
      readFileSync('.tmp-testbotpro/bench-classify-correct/ts-mini-classifier-precision.json', 'utf8'),
    ) as { corpus: string };
    expect(results.corpus).toBe('ts-mini');
  }, 60_000);

  it('counts a misclassified wrong test as a false block once its composed confidence clears the gate', async () => {
    const generator = new FixtureGenerator({ 'clamp:adversarial': ADVERSARIAL });
    const classifier = new FixtureClassifier({
      'clamp.adversarial.0': CORRECT_VIOLATION_VERDICT,
      'clamp.adversarial.1': WRONG_WRONG_TEST_VERDICT,
    });

    // clamp's spec.md has no numeric literals, so the spec-fidelity lint always
    // caps composed confidence around 0.7 here; use a lower gate to demonstrate
    // the false-block count without depending on that unrelated cap.
    const { classifierPrecision } = await runBenchmark(
      {
        corpus: 'ts-mini',
        out: '.tmp-testbotpro/bench-classify-false-block',
        only: ['clamp'],
        classify: true,
        gateConfidence: 0.5,
      },
      generator,
      classifier,
    );

    const adv = classifierPrecision!.find((s) => s.mode === 'adversarial')!;
    expect(adv.groundTruthWrongTests).toBe(1);
    expect(adv.falseBlockRate).toBe(1); // the mistaken spec-violation verdict would have gated
  }, 60_000);

  it.each([
    ['spec-ambiguity', 0.95],
    ['test-wrong', 0.9],
    ['environment', 0.9],
  ] as const)(
    'never counts non-blocking %s verdict as a false block even at low gateConfidence',
    async (classification, confidence) => {
      const generator = new FixtureGenerator({ 'clamp:adversarial': ADVERSARIAL });
      const classifier = new FixtureClassifier({
        'clamp.adversarial.0': CORRECT_VIOLATION_VERDICT,
        'clamp.adversarial.1': JSON.stringify({
          findingId: 'clamp.adversarial.1',
          classification,
          violatedClaimId: null,
          rationale: `Classified as ${classification} for gate predicate test.`,
          confidence,
        }),
      });

      const { classifierPrecision } = await runBenchmark(
        {
          corpus: 'ts-mini',
          out: `.tmp-testbotpro/bench-classify-nonblocking-${classification}`,
          only: ['clamp'],
          classify: true,
          gateConfidence: 0.1,
        },
        generator,
        classifier,
      );

      const adv = classifierPrecision!.find((s) => s.mode === 'adversarial')!;
      expect(adv.groundTruthWrongTests).toBe(1);
      expect(adv.falseBlockRate).toBe(0);
    },
    60_000,
  );

  it('rejects --mutation combined with --classify', async () => {
    const generator = new FixtureGenerator({ 'clamp:adversarial': ADVERSARIAL });
    await expect(
      runBenchmark(
        { corpus: 'ts-mini', out: '.tmp-testbotpro/bench-classify-conflict', mutation: true, classify: true },
        generator,
      ),
    ).rejects.toThrow(/mutually exclusive/);
  });
});
