/** A sibling runtime function that the subject does NOT expose. */
export function siblingHelper(n: number): number {
  return n * 2;
}

/** A sibling runtime constant the subject does NOT expose. */
export const SIBLING_CONST = 'do-not-leak-me';

/** The scoring methodology, referenced by the subject's signature. */
export type Methodology = 'flat' | 'weighted';

/** Input shape referenced by the subject's signature. */
export interface HelperInput {
  /** how many points. */
  points: number;
  methodology: Methodology;
}

/** A type that nothing in the subject references. */
export interface UnusedShape {
  noise: boolean;
}
