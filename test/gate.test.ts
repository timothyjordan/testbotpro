import { describe, expect, it } from 'vitest';
import { blockingFindings, isBlockingClassification, shouldFail } from '../src/pipeline/gate.js';
import type { Classification, Finding } from '../src/triage/types.js';

function finding(classification: Classification, confidence: number): Finding {
  return {
    unit: 'u',
    testName: 't',
    classification,
    failedRuns: 3,
    totalRuns: 3,
    specFidelity: { assertedLiterals: [], unsupportedLiterals: [] },
    confidence,
  };
}

describe('CI gate', () => {
  it('blocks on a candidate bug at/above the threshold', () => {
    expect(shouldFail([finding('candidate-bug', 0.9)], 0.8)).toBe(true);
  });

  it('does not block on a candidate bug below the threshold', () => {
    expect(shouldFail([finding('candidate-bug', 0.7)], 0.8)).toBe(false);
  });

  it('never blocks on flaky findings, however confident', () => {
    expect(shouldFail([finding('flaky', 1)], 0.8)).toBe(false);
  });

  it('defaults to a 0.8 threshold', () => {
    expect(shouldFail([finding('candidate-bug', 0.8)])).toBe(true);
    expect(shouldFail([finding('candidate-bug', 0.79)])).toBe(false);
  });

  it('returns only the blocking findings', () => {
    const all = [finding('candidate-bug', 0.9), finding('candidate-bug', 0.5), finding('flaky', 1)];
    expect(blockingFindings(all, 0.8)).toHaveLength(1);
  });

  it('never blocks on non-blocking classifications even at low gate confidence', () => {
    for (const c of ['spec-ambiguity', 'test-wrong', 'environment', 'flaky', 'passed'] as const) {
      expect(isBlockingClassification(c, 1.0, 0.1)).toBe(false);
    }
    expect(isBlockingClassification('spec-violation', 0.5, 0.5)).toBe(true);
    expect(isBlockingClassification('candidate-bug', 0.5, 0.5)).toBe(true);
  });
});
