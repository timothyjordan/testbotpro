/**
 * How tests are generated — the core experimental contrast of the product.
 * `adversarial` = spec-only example tests; `property` = spec-only fast-check
 * properties/metamorphic relations; `e2e-http` = spec-only HTTP tests against a
 * running app (authorization/negative invariants); `e2e-browser` = spec-only
 * Playwright tests for UI-observable claims against the same app; `e2e-cli` =
 * spec-only tests that drive a published CLI binary as a subprocess and assert
 * on exit code / output / file effects; `baseline` = the impl-aware control,
 * benchmark-only (plan refuses it: plan never ships implementation source).
 */
export type GenerationMode =
  | 'adversarial'
  | 'property'
  | 'e2e-http'
  | 'e2e-browser'
  | 'e2e-cli'
  | 'baseline';

export interface GenerationRequest {
  unit: string;
  mode: GenerationMode;
  /** Optional language adapter id for unit/property modes (defaults to 'typescript'). */
  language?: string;
  /** Spec text — required for adversarial (the oracle). */
  specText?: string;
  /**
   * What the adversary is allowed to see about the code's shape. For unit modes
   * this is the .d.ts façade; for e2e-http it is the @target signature + the
   * HTTP contract. Never the implementation/handler source.
   */
  facade?: string;
  /** Full implementation source — only for the baseline (the control). */
  implementationSource?: string;
}

export interface GenerationResult {
  mode: GenerationMode;
  unit: string;
  /** The generated Vitest test file (imports the unit from `@subject`). */
  testCode: string;
  /** Raw model response, retained for debugging. */
  raw?: string;
}

/** Pluggable generator. AnthropicGenerator calls the API; FixtureGenerator is for tests. */
export interface TestGenerator {
  generate(req: GenerationRequest): Promise<GenerationResult>;
}
