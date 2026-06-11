import { describe, expect, it } from 'vitest';
import { composeConfidence } from '../src/classify/confidence.js';
import type { ClassifierVerdict, ClassifyOutcome } from '../src/classify/types.js';

function ok(partial: Partial<ClassifierVerdict>): ClassifyOutcome {
  return {
    status: 'ok',
    verdict: {
      findingId: 'u.adversarial.0',
      classification: 'spec-violation',
      violatedClaimId: 'u-1',
      rationale: 'r',
      confidence: 0.85,
      ...partial,
    },
  };
}

const FULL_REPRO = { failedRuns: 3, totalRuns: 3, cleanFidelity: true };

describe('composeConfidence (stage-3, calibrated against the 0.8 gate)', () => {
  it('a reproduced, clean violation of an acceptance claim gates', () => {
    const c = composeConfidence({ ...FULL_REPRO, outcome: ok({}), claimAuthority: 1 });
    expect(c.classification).toBe('spec-violation');
    expect(c.confidence).toBe(0.85);
    expect(c.confidence).toBeGreaterThanOrEqual(0.8);
  });

  it('a spec-authority claim gates identically (weight 1.0)', () => {
    const c = composeConfidence({ ...FULL_REPRO, outcome: ok({}), claimAuthority: 2 });
    expect(c.confidence).toBe(0.85);
  });

  it('a docs-authority claim does NOT gate at classifier confidence 0.85', () => {
    const c = composeConfidence({ ...FULL_REPRO, outcome: ok({}), claimAuthority: 3 });
    expect(c.confidence).toBe(0.72);
    expect(c.confidence).toBeLessThan(0.8);
  });

  it('a names-authority claim can never gate', () => {
    const c = composeConfidence({
      ...FULL_REPRO,
      outcome: ok({ confidence: 1 }),
      claimAuthority: 5,
    });
    expect(c.confidence).toBeLessThan(0.8);
  });

  it('an unidentified claim weights like docs-adjacent (0.7)', () => {
    const c = composeConfidence({
      ...FULL_REPRO,
      outcome: ok({ violatedClaimId: null }),
      claimAuthority: null,
    });
    expect(c.confidence).toBe(0.6); // 0.85 * 0.7
  });

  it('partial reproduction scales the violation down', () => {
    const c = composeConfidence({
      failedRuns: 2,
      totalRuns: 3,
      cleanFidelity: true,
      outcome: ok({ confidence: 0.9 }),
      claimAuthority: 1,
    });
    expect(c.confidence).toBe(0.6); // (2/3) * 0.9
  });

  it('spec-ambiguity is hard-capped at 0.5 and never gates', () => {
    const c = composeConfidence({
      ...FULL_REPRO,
      outcome: ok({ classification: 'spec-ambiguity', confidence: 0.95 }),
      claimAuthority: 1,
    });
    expect(c.classification).toBe('spec-ambiguity');
    expect(c.confidence).toBe(0.5);
  });

  it('test-wrong and environment compose to fixed low confidence', () => {
    const tw = composeConfidence({
      ...FULL_REPRO,
      outcome: ok({ classification: 'test-wrong', violatedClaimId: null }),
      claimAuthority: null,
    });
    expect(tw).toEqual({ classification: 'test-wrong', confidence: 0.2 });

    const env = composeConfidence({
      ...FULL_REPRO,
      outcome: ok({ classification: 'environment', violatedClaimId: null }),
      claimAuthority: null,
    });
    expect(env).toEqual({ classification: 'environment', confidence: 0.3 });
  });

  it('an invalid classifier output keeps candidate-bug capped just below the gate', () => {
    const invalid: ClassifyOutcome = { status: 'invalid', reason: 'garbage' };
    const c = composeConfidence({ ...FULL_REPRO, outcome: invalid, claimAuthority: null });
    expect(c.classification).toBe('candidate-bug');
    expect(c.confidence).toBe(0.75);
    expect(c.confidence).toBeLessThan(0.8);
  });

  it('an invalid output with dirty fidelity caps lower still', () => {
    const invalid: ClassifyOutcome = { status: 'invalid', reason: 'garbage' };
    const c = composeConfidence({
      failedRuns: 3,
      totalRuns: 3,
      cleanFidelity: false,
      outcome: invalid,
      claimAuthority: null,
    });
    expect(c.confidence).toBe(0.7);
  });
});
