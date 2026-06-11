import { z } from 'zod';
import type { GenerationMode } from '../generate/types.js';
import type { SpecClaim } from '../spec/schema.js';
import type { SpecFidelity } from '../triage/types.js';

/**
 * Written by `judge` for each candidate-bug finding — everything the stage-2
 * classifier may see. The implementation is NEVER included: oracle independence
 * extends to the explanation step, so the classifier judges the failure against
 * the spec, not against what the code happens to do.
 */
export interface ClassifyRequestFile {
  findingId: string;
  unit: string;
  mode: GenerationMode;
  testName: string;
  specText: string;
  claims: SpecClaim[];
  facade: string;
  testCode: string;
  failureMessage?: string;
  reproduction: { failedRuns: number; totalRuns: number };
  specFidelity: SpecFidelity;
  /** Path (relative to the work dir) where the verdict JSON goes. */
  responsePath: string;
}

export const classifierVerdictSchema = z.object({
  findingId: z.string(),
  classification: z.enum(['spec-violation', 'spec-ambiguity', 'test-wrong', 'environment']),
  /** The single spec claim the failure violates, or null when none applies. */
  violatedClaimId: z.string().nullable(),
  rationale: z.string().min(1),
  confidence: z.number().min(0).max(1),
});

export type ClassifierVerdict = z.infer<typeof classifierVerdictSchema>;

/**
 * A verdict, or the explicit record that the model never produced a valid one.
 * `invalid` keeps the finding's mechanical classification with capped
 * confidence — the gate never depends on an unvalidated model string.
 */
export type ClassifyOutcome =
  | { status: 'ok'; verdict: ClassifierVerdict }
  | { status: 'invalid'; reason: string };

export interface Classifier {
  classify(req: ClassifyRequestFile): Promise<ClassifyOutcome>;
}
