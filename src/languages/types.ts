import type { RunGeneratedTestOptions, TestRunResult } from '../sandbox/execute.js';
import type { ImportLintInput, ImportViolation } from '../triage/importLint.js';
import type { TestBlock } from '../triage/mechanical.js';

export type UnitGenerationMode = 'adversarial' | 'property' | 'baseline';

/**
 * Language adapter boundary for unit and property testing.
 *
 * Each supported language implements these four core responsibilities:
 *   1. Body-stripped façade generation (preserving the black-box invariant).
 *   2. Sandboxed test execution against the real implementation.
 *   3. Barrier-bypass lint + per-case block extraction + failure classification.
 *   4. Language-specific prompt templates and metadata.
 */
export interface LanguageAdapter {
  /** Stable identifier, e.g. 'typescript', 'python', 'go'. */
  readonly id: string;
  /** File extensions handled by this adapter (lowercase, leading dot), e.g. ['.ts', '.js']. */
  readonly extensions: readonly string[];
  /** File extension for generated unit/property test files, e.g. '.test.ts' or '_test.py'. */
  readonly testFileExtension: string;
  /** Markdown code-fence language tag for façades and generated tests, e.g. 'ts', 'py'. */
  readonly codeFenceLang: string;
  /** Default module/import specifier the test uses to reach the subject, e.g. '@subject'. */
  readonly subjectSpecifier: string;

  /**
   * Build the black-box façade (public signatures, types, docstrings, zero
   * implementation bodies). Must throw if a façade cannot be safely built.
   */
  generateFacade(sourcePath: string): string;

  /**
   * Execute a generated test file against the real implementation in an
   * isolated process/temp directory and return normalized pass/fail results.
   */
  runUnitTest(opts: RunGeneratedTestOptions): Promise<TestRunResult>;

  /**
   * Static barrier lint: detect imports, dynamic loads, or filesystem reads in
   * `testCode` that bypass `allowedSpecifier` to read the implementation.
   */
  lintBarrier(input: ImportLintInput): ImportViolation[];

  /**
   * Split `testCode` into per-case blocks for spec-fidelity attribution.
   * Returning an empty array falls back to file-level fidelity.
   */
  extractTestBlocks(testCode: string): TestBlock[];

  /**
   * Classify runner-specific failure messages so mechanical triage can demote
   * broken test harness/import errors vs. subject bugs.
   */
  classifyFailure?(failureMessage: string | undefined): 'environment' | 'test-wrong' | undefined;

  /** Load the system prompt for unit/property modes (`adversarial`, `property`, `baseline`). */
  loadSystemPrompt(mode: UnitGenerationMode): string;

  /** Closing instruction appended to the per-unit generation prompt. */
  buildClosingInstruction(mode: UnitGenerationMode): string;

  /**
   * Optional language-specific test hygiene notes (for example, checking that
   * property tests pass a deterministic seed).
   */
  lintTestHygiene?(testCode: string): string[];
}
