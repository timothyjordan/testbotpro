import { offsetOf, spliceRange } from './source.js';
import type { Mutant, MutationEngine, MutationInput } from './types.js';

/** A Stryker logger that swallows everything (we only want the mutants). */
const noopLogger = {
  isTraceEnabled: () => false,
  isDebugEnabled: () => false,
  isInfoEnabled: () => false,
  isWarnEnabled: () => false,
  isErrorEnabled: () => false,
  isFatalEnabled: () => false,
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  fatal: () => {},
};

/** The shape of a Stryker instrumenter mutant we rely on. */
interface StrykerMutant {
  id: string;
  mutatorName: string;
  replacement: string;
  location: { start: { line: number; column: number }; end: { line: number; column: number } };
}

/**
 * The DEFAULT mutation engine, wrapping Stryker's instrumenter
 * (`@stryker-mutator/instrumenter`, Apache-2.0). The instrumenter generates the
 * canonical mutant set for JS/TS; we use only its mutant LIST (mutatorName +
 * replacement + location) and materialize each as a standalone source by
 * splicing the replacement into the original at the reported line/column range.
 * We never use Stryker's instrumented "mutant switch" output or its runner.
 *
 * The dependency is OPTIONAL and lazy-loaded, so the core install stays lean;
 * resolveMutationEngine falls back to the built-in engine when it is absent.
 */
export class StrykerMutationEngine implements MutationEngine {
  /** Throws if the optional dependency is not installed. */
  static async create(): Promise<StrykerMutationEngine> {
    const mod = (await import('@stryker-mutator/instrumenter')) as {
      Instrumenter: new (logger: unknown) => {
        instrument(
          files: ReadonlyArray<{ name: string; content: string; mutate: boolean }>,
          options: { plugins: unknown[] | null; ignorers: unknown[]; excludedMutations: string[]; noHeader?: boolean },
        ): Promise<{ mutants: ReadonlyArray<StrykerMutant> }>;
      };
    };
    return new StrykerMutationEngine(new mod.Instrumenter(noopLogger));
  }

  private constructor(
    private readonly instrumenter: {
      instrument(
        files: ReadonlyArray<{ name: string; content: string; mutate: boolean }>,
        options: { plugins: unknown[] | null; ignorers: unknown[]; excludedMutations: string[]; noHeader?: boolean },
      ): Promise<{ mutants: ReadonlyArray<StrykerMutant> }>;
    },
  ) {}

  async mutate(input: MutationInput): Promise<Mutant[]> {
    const result = await this.instrumenter.instrument(
      [{ name: input.filePath, content: input.source, mutate: true }],
      { plugins: null, ignorers: [], excludedMutations: [], noHeader: true },
    );

    return result.mutants.map((m) => {
      // Stryker's instrumenter reports 0-based lines (its columns are 0-based
      // too); offsetOf expects a 1-based line, so add 1. Verified empirically
      // across sources with 0, 1, and 3 leading lines: the reported line is
      // always our line minus one. Without this shift the splice lands one line
      // too high and corrupts the source into a non-compiling mutant, which the
      // benchmark then counts as survived (the false-0% bug).
      const startLine = m.location.start.line + 1;
      const endLine = m.location.end.line + 1;
      const start = offsetOf(input.source, startLine, m.location.start.column);
      const end = offsetOf(input.source, endLine, m.location.end.column);
      return {
        id: m.id,
        operator: m.mutatorName,
        location: { startLine, endLine },
        mutatedSource: spliceRange(input.source, start, end, m.replacement),
      };
    });
  }
}
