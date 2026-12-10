import type { Classification, Finding } from '../triage/types.js';

/** Default confidence a candidate bug must clear to block a CI run. */
export const DEFAULT_GATE_CONFIDENCE = 0.8;

/**
 * Shared gate predicate: returns true only for reproduced candidate bugs (stage 1)
 * or classified spec-violations (stage 2) at or above the confidence threshold.
 * Everything else (ambiguity, flaky, test-wrong, environment, lower-confidence)
 * is reported but never blocks, so the gate does not cry wolf and get disabled.
 */
export function isBlockingClassification(
  classification: Classification,
  confidence: number,
  gateConfidence: number = DEFAULT_GATE_CONFIDENCE,
): boolean {
  return (
    (classification === 'candidate-bug' || classification === 'spec-violation') &&
    confidence >= gateConfidence
  );
}

/**
 * Findings that should BLOCK a CI gate: reproduced candidate bugs (stage 1) or
 * classified spec-violations (stage 2) at or above the confidence threshold.
 */
export function blockingFindings(
  findings: Finding[],
  gateConfidence: number = DEFAULT_GATE_CONFIDENCE,
): Finding[] {
  return findings.filter((f) =>
    isBlockingClassification(f.classification, f.confidence, gateConfidence),
  );
}

export function shouldFail(
  findings: Finding[],
  gateConfidence: number = DEFAULT_GATE_CONFIDENCE,
): boolean {
  return blockingFindings(findings, gateConfidence).length > 0;
}
