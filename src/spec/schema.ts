import { z } from 'zod';

/**
 * A Spec Bundle is the test-writer's ONLY source of intended behavior. It is
 * derived from intent (acceptance criteria, issues, docs, types, names) — never
 * from the implementation under test. This is the core invariant of the product:
 * the oracle must not come from the code being tested.
 */

/** Positive = "should do X". Negative = "should NOT do Y" (first-class). */
export const specClaimKind = z.enum(['positive', 'negative']);
export type SpecClaimKind = z.infer<typeof specClaimKind>;

/**
 * Where a claim came from, highest authority first. Authority lets triage
 * distinguish a real spec violation (high authority) from a mere ambiguity
 * inferred from names/types (low authority).
 */
export const specSource = z.enum(['acceptance', 'spec', 'docs', 'types', 'names']);
export type SpecSource = z.infer<typeof specSource>;

/** Default authority (1 = strongest) for each source. */
export const AUTHORITY_BY_SOURCE: Record<SpecSource, number> = {
  acceptance: 1,
  spec: 2,
  docs: 3,
  types: 4,
  names: 5,
};

export const specClaimSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  kind: specClaimKind,
  source: specSource,
  /** 1 (strongest) .. 5 (weakest, e.g. inferred from a name). */
  authority: z.number().int().min(1).max(5),
});
export type SpecClaim = z.infer<typeof specClaimSchema>;

export const specBundleSchema = z.object({
  /** Identifier of the unit under test (module/function name). */
  unit: z.string().min(1),
  /** Optional one-line summary of what the unit is for. */
  description: z.string().optional(),
  claims: z.array(specClaimSchema).min(1),
});
export type SpecBundle = z.infer<typeof specBundleSchema>;

/** Validate an untrusted object as a SpecBundle (throws on failure). */
export function parseSpecBundle(value: unknown): SpecBundle {
  return specBundleSchema.parse(value);
}
