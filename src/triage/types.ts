/**
 * Finding classifications across both triage stages. Stage 1 (mechanical, no
 * model) produces `candidate-bug` / `flaky` / `test-wrong`. Stage 2 (the model
 * classifier, applied by `report`) refines candidate-bugs into `spec-violation`
 * (a real bug report), `spec-ambiguity` (the spec does not clearly decide the
 * case — a question, not a bug), `test-wrong`, or `environment`. `test-wrong`
 * also covers stage-1 demotions: assertions that can never pass against ANY
 * implementation (fresh-identity comparisons, matcher crashes).
 */
export type Classification =
  | 'candidate-bug'
  | 'spec-violation'
  | 'spec-ambiguity'
  | 'environment'
  | 'flaky'
  | 'test-wrong'
  | 'passed';

/** The stage-2 classifier's contribution to a finding (attached by `report`). */
export interface ClassifierResult {
  status: 'ok' | 'invalid';
  /** The verdict's classification (status 'ok' only). */
  classification?: 'spec-violation' | 'spec-ambiguity' | 'test-wrong' | 'environment';
  /** The single spec claim the failure violates, when one applies. */
  violatedClaimId?: string | null;
  rationale?: string;
  /** The classifier's OWN confidence, before composition. */
  confidence?: number;
  /** Why the model's output was unusable (status 'invalid' only). */
  reason?: string;
}

/** Per-test observation gathered across N reproduction runs. */
export interface CaseObservation {
  name: string;
  /** Status from each reproduction run, in order. */
  statuses: Array<'passed' | 'failed'>;
  /** Assertion/error text from a failing run (never implementation source). */
  failureMessage?: string;
}

export interface SpecFidelity {
  /** Literal values the test asserts on (from toBe/toEqual/...). */
  assertedLiterals: string[];
  /** Asserted literals NOT found anywhere in the spec text. */
  unsupportedLiterals: string[];
}

export interface Finding {
  unit: string;
  /** Generation mode that produced the failing test (set by judge). */
  mode?: import('../generate/types.js').GenerationMode;
  /** Stable id `<unit>.<mode>.<index>` (set by judge; keys the classify handshake). */
  id?: string;
  testName: string;
  classification: Classification;
  /** Number of runs in which the test failed. */
  failedRuns: number;
  totalRuns: number;
  failureMessage?: string;
  specFidelity: SpecFidelity;
  /**
   * 0..1 — the finding's CURRENT confidence: stage-1 (reproduction × fidelity,
   * possibly capped) until `report` runs, then the composed stage-2 value.
   */
  confidence: number;
  /** Non-gating risk notes (e.g. an unseeded fc.assert in the generated test). */
  notes?: string[];
  /** Stage-2 classifier result, attached by `report`. */
  classifier?: ClassifierResult;
}
