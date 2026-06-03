import type { TestGenerator } from '../types.js';
import { AnthropicGenerator } from './anthropic.js';
import type { ProviderId, ProviderSpec } from './types.js';

const PROVIDER_IDS: ProviderId[] = ['anthropic', 'openai', 'command'];

/** Read a provider spec from the environment (overridable per call). */
export function readProviderSpecFromEnv(env: NodeJS.ProcessEnv = process.env): ProviderSpec {
  const id = (env.TESTBOTPRO_PROVIDER ?? 'anthropic') as ProviderId;
  const maxTokens = env.TESTBOTPRO_MAX_TOKENS ? Number(env.TESTBOTPRO_MAX_TOKENS) : undefined;
  return {
    id,
    model: env.TESTBOTPRO_MODEL,
    baseUrl: env.TESTBOTPRO_BASE_URL,
    apiKey: env.TESTBOTPRO_API_KEY,
    command: env.TESTBOTPRO_GEN_COMMAND,
    maxTokens: Number.isFinite(maxTokens) ? maxTokens : undefined,
  };
}

/**
 * Resolve a generation provider from a spec (falling back to the environment).
 * Providers are constructed lazily and do NOT require a key at construction —
 * only an actual generation call does. This is the seam the CLI, the benchmark,
 * and (later) the host-agent path plug into.
 */
export function resolveProvider(overrides: Partial<ProviderSpec> = {}): TestGenerator {
  const spec: ProviderSpec = { ...readProviderSpecFromEnv(), ...overrides };

  switch (spec.id) {
    case 'anthropic':
      return new AnthropicGenerator({ model: spec.model, maxTokens: spec.maxTokens });
    // 'openai' and 'command' are added in M2.2 (TJ-692).
    default:
      throw new Error(
        `unknown generation provider "${spec.id}". Known providers: ${PROVIDER_IDS.join(', ')}. ` +
          `Set TESTBOTPRO_PROVIDER to one of these.`,
      );
  }
}
