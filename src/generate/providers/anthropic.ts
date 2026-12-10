import Anthropic from '@anthropic-ai/sdk';
import { getLanguageAdapter } from '../../languages/registry.js';
import { extractTestCode } from '../extract.js';
import { buildUserContent, loadSystemPrompt } from '../prompts.js';
import type { GenerationRequest, GenerationResult, TestGenerator } from '../types.js';
import type { Completer } from './types.js';

/** Default per the claude-api guidance: most capable model unless overridden. */
export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-4-8';
const DEFAULT_MODEL = process.env.TESTBOTPRO_MODEL ?? DEFAULT_ANTHROPIC_MODEL;

export interface AnthropicGeneratorOptions {
  /** Inject a client (e.g. for a different base URL). Defaults to env credentials. */
  client?: Anthropic;
  /** Override the model. Defaults to TESTBOTPRO_MODEL or claude-opus-4-8. */
  model?: string;
  maxTokens?: number;
  /** Per-request timeout in ms. Uses Anthropic SDK default when omitted. */
  timeoutMs?: number;
}

/**
 * Generates tests by calling the Anthropic API. The static system prompt is sent
 * as a cache_control block (stable across every corpus item); the volatile
 * per-unit spec/façade/implementation goes in the user turn, after the cached
 * prefix, so the cache actually hits across a benchmark run.
 *
 * The client is created lazily on first generate(), so this provider can be
 * constructed (e.g. by resolveProvider) without an API key present — only an
 * actual generation call requires ANTHROPIC_API_KEY.
 */
export class AnthropicGenerator implements TestGenerator, Completer {
  private client: Anthropic | undefined;
  private readonly model: string;
  private readonly maxTokens: number;
  private readonly timeoutMs: number | undefined;

  constructor(opts: AnthropicGeneratorOptions = {}) {
    this.client = opts.client;
    this.model = opts.model ?? DEFAULT_MODEL;
    this.maxTokens = opts.maxTokens ?? 16000;
    this.timeoutMs = opts.timeoutMs;
  }

  async complete(system: string, user: string): Promise<string> {
    this.client ??= new Anthropic(
      this.timeoutMs !== undefined ? { timeout: this.timeoutMs } : undefined,
    ); // reads ANTHROPIC_API_KEY here, not at construction

    const response = await this.client.messages.create(
      {
        model: this.model,
        max_tokens: this.maxTokens,
        thinking: { type: 'adaptive' },
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: user }],
      },
      this.timeoutMs !== undefined ? { timeout: this.timeoutMs } : undefined,
    );

    return response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('\n');
  }

  async generate(req: GenerationRequest): Promise<GenerationResult> {
    const text = await this.complete(loadSystemPrompt(req.mode, req.language), buildUserContent(req));
    const preferredLang = req.language ? getLanguageAdapter(req.language).codeFenceLang : 'ts';
    return { mode: req.mode, unit: req.unit, testCode: extractTestCode(text, preferredLang), raw: text };
  }
}
