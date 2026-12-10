import type { TestGenerator } from '../types.js';
import { AnthropicGenerator } from './anthropic.js';
import { CommandGenerator } from './command.js';
import { OpenAIGenerator } from './openai.js';
import type { Completer, ProviderId, ProviderSpec } from './types.js';

const PROVIDER_IDS: ProviderId[] = ['anthropic', 'openai', 'command'];

/** Read a provider spec from the environment (overridable per call). */
export function readProviderSpecFromEnv(env: NodeJS.ProcessEnv = process.env): ProviderSpec {
  const id = (env.TESTBOTPRO_PROVIDER ?? 'anthropic') as ProviderId;
  const maxTokens = env.TESTBOTPRO_MAX_TOKENS ? Number(env.TESTBOTPRO_MAX_TOKENS) : undefined;
  const timeoutMs = env.TESTBOTPRO_GEN_TIMEOUT_MS ? Number(env.TESTBOTPRO_GEN_TIMEOUT_MS) : undefined;
  return {
    id,
    model: env.TESTBOTPRO_MODEL,
    baseUrl: env.TESTBOTPRO_BASE_URL,
    apiKey: env.TESTBOTPRO_API_KEY,
    command: env.TESTBOTPRO_GEN_COMMAND,
    maxTokens: Number.isFinite(maxTokens) ? maxTokens : undefined,
    timeoutMs:
      timeoutMs !== undefined && Number.isFinite(timeoutMs) && timeoutMs > 0
        ? timeoutMs
        : undefined,
  };
}

/**
 * Resolve a generation provider from a spec (falling back to the environment).
 * Providers are constructed lazily and do NOT require a key at construction —
 * only an actual generation call does. This is the seam the CLI, the benchmark,
 * and (later) the host-agent path plug into.
 */
export function resolveProvider(overrides: Partial<ProviderSpec> = {}): TestGenerator & Completer {
  const spec: ProviderSpec = { ...readProviderSpecFromEnv(), ...overrides };

  switch (spec.id) {
    case 'anthropic':
      return new AnthropicGenerator({
        model: spec.model,
        maxTokens: spec.maxTokens,
        timeoutMs: spec.timeoutMs,
      });
    case 'openai': {
      if (!spec.baseUrl) throw new Error('openai provider requires TESTBOTPRO_BASE_URL');
      if (!spec.model) throw new Error('openai provider requires TESTBOTPRO_MODEL');
      return new OpenAIGenerator({
        model: spec.model,
        baseUrl: spec.baseUrl,
        apiKey: spec.apiKey,
        maxTokens: spec.maxTokens,
        timeoutMs: spec.timeoutMs,
      });
    }
    case 'command': {
      if (!spec.command) throw new Error('command provider requires TESTBOTPRO_GEN_COMMAND');
      return new CommandGenerator({ command: spec.command, timeoutMs: spec.timeoutMs });
    }
    default:
      throw new Error(
        `unknown generation provider "${spec.id}". Known providers: ${PROVIDER_IDS.join(', ')}. ` +
          `Set TESTBOTPRO_PROVIDER to one of these.`,
      );
  }
}

/** The same provider resolution, viewed through the raw model-call seam. */
export function resolveCompleter(overrides: Partial<ProviderSpec> = {}): Completer {
  return resolveProvider(overrides);
}
