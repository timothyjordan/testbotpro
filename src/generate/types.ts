/**
 * How tests are generated — the core experimental contrast of the product.
 * `adversarial` = spec-only example tests; `property` = spec-only fast-check
 * properties/metamorphic relations; `baseline` = the impl-aware control,
 * benchmark-only (plan refuses it: plan never ships implementation source).
 */
export type GenerationMode = 'adversarial' | 'property' | 'baseline';

export interface GenerationRequest {
  unit: string;
  mode: GenerationMode;
  /** Spec text — required for adversarial (the oracle). */
  specText?: string;
  /** Public declarations (.d.ts façade) — what the adversary is allowed to see. */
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
