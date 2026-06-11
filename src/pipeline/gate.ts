import type { Finding } from '../triage/types.js';

/** Default confidence a candidate bug must clear to block a CI run. */
export const DEFAULT_GATE_CONFIDENCE = 0.8;

/**
 * Findings that should BLOCK a CI gate: reproduced candidate bugs (stage 1) or
 * classified spec-violations (stage 2) at or above the confidence threshold.
 * Everything else (ambiguity, flaky, test-wrong, environment, lower-confidence)
 * is reported but never blocks, so the gate does not cry wolf and get disabled.
 */
export function blockingFindings(
  findings: Finding[],
  gateConfidence: number = DEFAULT_GATE_CONFIDENCE,
): Finding[] {
  return findings.filter(
    (f) =>
      (f.classification === 'candidate-bug' || f.classification === 'spec-violation') &&
      f.confidence >= gateConfidence,
  );
}

export function shouldFail(
  findings: Finding[],
  gateConfidence: number = DEFAULT_GATE_CONFIDENCE,
): boolean {
  return blockingFindings(findings, gateConfidence).length > 0;
}
