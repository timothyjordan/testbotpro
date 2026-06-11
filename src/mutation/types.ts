/**
 * A single labeled mutant: the correct source with exactly ONE change applied.
 * Because each mutant is a standalone source string, it slots straight into the
 * existing sandbox as a `subjectPath` — no mutation-switching, no Stryker
 * runtime. The benchmark mounts the adversary's spec-only tests against each
 * mutant and counts it killed when a test fails on it that passes on correct.
 */
export interface Mutant {
  /** Stable id within a mutate() call. */
  id: string;
  /** Mutation operator name (e.g. ConditionalBoundary, ArithmeticOperator). */
  operator: string;
  /** 1-based line range of the change in the original source. */
  location: { startLine: number; endLine: number };
  /** The full source with this one mutation applied. */
  mutatedSource: string;
}

export interface MutationInput {
  /** Absolute path to the source being mutated (for diagnostics / parser hints). */
  filePath: string;
  /** The correct source text. */
  source: string;
}

/** Pluggable mutant generator. Stryker is the default; a built-in engine is the fallback. */
export interface MutationEngine {
  mutate(input: MutationInput): Promise<Mutant[]>;
}
