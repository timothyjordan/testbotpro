import type { GenerationMode } from '../generate/types.js';

/**
 * Per-test outcome on BOTH implementations. The benchmark mounts the same
 * generated test against the buggy implementation (the unit under test) and the
 * correct one (used only for scoring — never shown to the generator).
 */
export interface CaseStatus {
  name: string;
  /** Stable status against the buggy implementation across N reproduction runs. */
  buggy: 'passed' | 'failed';
  /** Status against the correct implementation. */
  correct: 'passed' | 'failed';
}

export interface ItemScore {
  unit: string;
  mode: GenerationMode;
  totalTests: number;
  /**
   * A bug-catching test fails on the buggy impl AND passes on the correct one —
   * i.e. it encodes the spec and the bug violates it. This is the rigorous
   * criterion: a test that fails on both is implementation-encoding noise, not a
   * caught bug.
   */
  bugCatchingTests: string[];
  bugCaught: boolean;
  /**
   * Fraction of generated tests that PASS on the correct implementation. Tests
   * that fail on correct code encode the implementation's (buggy) behavior — the
   * exact Qodo/CoverUp pathology. Higher is better.
   */
  specFidelity: number;
  /** Mutation runs only: number of mutants generated from the correct source. */
  mutantsTotal?: number;
  /** Mutation runs only: mutants killed (a passing-on-correct test failed on the mutant). */
  mutantsKilled?: number;
  /** Mutation runs only: mutantsKilled / mutantsTotal (the suite's mutation score). */
  mutationScore?: number;
}

export function scoreItem(unit: string, mode: GenerationMode, cases: CaseStatus[]): ItemScore {
  const total = cases.length;
  const bugCatching = cases
    .filter((c) => c.buggy === 'failed' && c.correct === 'passed')
    .map((c) => c.name);
  const passOnCorrect = cases.filter((c) => c.correct === 'passed').length;

  return {
    unit,
    mode,
    totalTests: total,
    bugCatchingTests: bugCatching,
    bugCaught: bugCatching.length > 0,
    specFidelity: total === 0 ? 0 : round3(passOnCorrect / total),
  };
}

export interface ModeSummary {
  mode: GenerationMode;
  items: number;
  bugsCaught: number;
  /** Items with a bug-catching test / total items. */
  bugCatchRate: number;
  /** Mean spec-fidelity across items that produced at least one test. */
  meanSpecFidelity: number;
  /** Mutation runs only: mean mutation score across items that generated mutants. */
  meanMutationScore?: number;
}

export function summarizeMode(mode: GenerationMode, scores: ItemScore[]): ModeSummary {
  const items = scores.length;
  const bugsCaught = scores.filter((s) => s.bugCaught).length;
  const withTests = scores.filter((s) => s.totalTests > 0);
  const meanFidelity =
    withTests.length === 0
      ? 0
      : withTests.reduce((acc, s) => acc + s.specFidelity, 0) / withTests.length;

  const withMutants = scores.filter((s) => (s.mutantsTotal ?? 0) > 0);
  const meanMutationScore =
    withMutants.length === 0
      ? undefined
      : round3(
          withMutants.reduce((acc, s) => acc + (s.mutationScore ?? 0), 0) / withMutants.length,
        );

  return {
    mode,
    items,
    bugsCaught,
    bugCatchRate: items === 0 ? 0 : round3(bugsCaught / items),
    meanSpecFidelity: round3(meanFidelity),
    ...(meanMutationScore !== undefined ? { meanMutationScore } : {}),
  };
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
