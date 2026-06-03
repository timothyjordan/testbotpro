/** Built-in provider ids. `openai` and `command` are wired in M2.2. */
export type ProviderId = 'anthropic' | 'openai' | 'command';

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
}
