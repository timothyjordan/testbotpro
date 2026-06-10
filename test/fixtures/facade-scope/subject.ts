import type { HelperInput } from './helpers.js';

const SECRET_BODY_MARKER = 9999;

export interface Outcome {
  ok: boolean;
}

/**
 * Decide an outcome from a helper input.
 *
 * This JSDoc must survive into the façade — it carries intended behavior.
 */
export function decide(input: HelperInput): Outcome {
  return { ok: input.points >= SECRET_BODY_MARKER };
}
