import type { Classification } from '../triage/types.js';
import type { ClassifyOutcome } from './types.js';

export interface ComposeInput {
  failedRuns: number;
  totalRuns: number;
  /** True when the spec-fidelity lint found no unsupported asserted literals. */
  cleanFidelity: boolean;
  outcome: ClassifyOutcome;
  /** Authority (1 strongest .. 5 weakest) of the violated claim, null if none. */
  claimAuthority: number | null;
}

export interface ComposedFinding {
  classification: Classification;
  confidence: number;
}

/**
 * Weight a claim's authority into the gate decision: violations of acceptance
 * criteria and explicit spec claims gate at full strength; docs-derived claims
 * need a near-certain classifier to gate; types/names-derived claims never can.
 */
function authorityWeight(authority: number | null): number {
  switch (authority) {
    case 1:
    case 2:
      return 1.0;
    case 3:
      return 0.85;
    case 4:
      return 0.7;
    case 5:
      return 0.55;
    default:
      return 0.7;
  }
}

/**
 * Stage-3 confidence composition: reproduction stability × spec-fidelity ×
 * classifier confidence × claim authority. Calibrated against the default CI
 * gate of 0.8: a reproduced, fidelity-clean spec-violation of an
 * acceptance/spec-authority claim at classifier confidence 0.85 composes to
 * 0.85 (gates); the same against a docs claim composes to 0.72 (does not);
 * spec-ambiguity is hard-capped at 0.5 (never gates); an invalid classifier
 * output keeps the mechanical candidate-bug classification capped just below
 * the gate, so an unvalidated model string can never block a build.
 */
export function composeConfidence(input: ComposeInput): ComposedFinding {
  const r = input.totalRuns > 0 ? input.failedRuns / input.totalRuns : 0;
  const s = input.cleanFidelity ? 1 : 0.7;

  if (input.outcome.status === 'invalid') {
    return { classification: 'candidate-bug', confidence: round2(Math.min(r * s, 0.75)) };
  }

  const { classification, confidence: c } = input.outcome.verdict;
  switch (classification) {
    case 'spec-violation':
      return {
        classification: 'spec-violation',
        confidence: round2(r * s * c * authorityWeight(input.claimAuthority)),
      };
    case 'spec-ambiguity':
      return { classification: 'spec-ambiguity', confidence: round2(Math.min(0.5, r * s * c)) };
    case 'test-wrong':
      return { classification: 'test-wrong', confidence: 0.2 };
    case 'environment':
      return { classification: 'environment', confidence: 0.3 };
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
