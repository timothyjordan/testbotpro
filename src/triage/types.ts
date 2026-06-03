/**
 * Mechanical (no-model) triage classifications for M0. The richer model-based
 * classifier (spec-violation / spec-ambiguity / test-wrong / environment) lands
 * in M1.
 */
export type Classification = 'candidate-bug' | 'flaky' | 'passed';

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
  testName: string;
  classification: Classification;
  /** Number of runs in which the test failed. */
  failedRuns: number;
  totalRuns: number;
  failureMessage?: string;
  specFidelity: SpecFidelity;
  /** 0..1 — combines reproduction stability with spec-fidelity. */
  confidence: number;
}
