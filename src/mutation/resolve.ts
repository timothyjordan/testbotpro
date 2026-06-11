import { BuiltinMutationEngine } from './builtin.js';
import type { MutationEngine } from './types.js';

export type MutationEngineId = 'stryker' | 'builtin';

export interface ResolveMutationOptions {
  /** Force an engine id (overrides the environment). */
  id?: MutationEngineId;
  /** Inject an engine directly (tests). */
  engine?: MutationEngine;
}

/** Read the configured engine id from the environment (default: stryker). */
export function readMutationEngineId(env: NodeJS.ProcessEnv = process.env): MutationEngineId {
  const id = env.TESTBOTPRO_MUTATION_ENGINE;
  return id === 'builtin' ? 'builtin' : 'stryker';
}

/**
 * Resolve a mutation engine. Stryker is the default; an injected engine or
 * `TESTBOTPRO_MUTATION_ENGINE=builtin` overrides it. If Stryker is selected but
 * its optional dependency is not installed, fall back to the built-in engine
 * (with a note) so the default "just works" without a heavy install.
 */
export async function resolveMutationEngine(
  overrides: ResolveMutationOptions = {},
): Promise<MutationEngine> {
  if (overrides.engine) return overrides.engine;

  const id = overrides.id ?? readMutationEngineId();
  if (id === 'builtin') return new BuiltinMutationEngine();

  try {
    const { StrykerMutationEngine } = await import('./stryker.js');
    return await StrykerMutationEngine.create();
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.error(
      `stryker mutation engine unavailable (${reason}); falling back to the built-in engine. ` +
        `Install @stryker-mutator/instrumenter for the full operator set.`,
    );
    return new BuiltinMutationEngine();
  }
}
