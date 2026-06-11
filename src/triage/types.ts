/**
 * Mechanical (no-model) triage classifications. `test-wrong` covers tests whose
 * failing assertion can never pass against ANY implementation (the comparison
 * itself is broken, e.g. a fresh identity built inside the matcher). The richer
 * model-based classifier (spec-violation / spec-ambiguity / environment) lands
 * in M1.
 */
export type Classification = 'candidate-bug' | 'flaky' | 'test-wrong' | 'passed';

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
  /** 0..1 — combines reproduction stability with spec-fidelity. */
  confidence: number;
  /** Non-gating risk notes (e.g. an unseeded fc.assert in the generated test). */
  notes?: string[];
}
