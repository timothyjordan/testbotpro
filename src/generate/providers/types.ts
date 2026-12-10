/** Built-in provider ids. `openai` and `command` are wired in M2.2. */
export type ProviderId = 'anthropic' | 'openai' | 'command';

/**
 * The raw model-call seam every provider exposes: one system prompt, one user
 * turn, the model's text back. Test generation AND finding classification both
 * compose this, so any provider that can generate can also classify.
 */
export interface Completer {
  complete(system: string, user: string): Promise<string>;
}

/** Resolved configuration for a generation provider. */
export interface ProviderSpec {
  id: ProviderId;
  /** Model name (provider-specific). */
  model?: string;
  /** Base URL for HTTP providers (OpenAI-compatible endpoints). */
  baseUrl?: string;
  /** API key for HTTP providers. Anthropic also reads ANTHROPIC_API_KEY directly. */
  apiKey?: string;
  /** Shell command for the `command` provider (receives the prompt on stdin). */
  command?: string;
  maxTokens?: number;
  /** Per-request generation timeout in ms (env: TESTBOTPRO_GEN_TIMEOUT_MS). */
  timeoutMs?: number;
}
