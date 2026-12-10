import { getLanguageAdapter } from '../../languages/registry.js';
import { extractTestCode } from '../extract.js';
import { buildUserContent, loadSystemPrompt } from '../prompts.js';
import type { GenerationRequest, GenerationResult, TestGenerator } from '../types.js';
import type { Completer } from './types.js';

export interface OpenAIGeneratorOptions {
  model: string;
  /** Base URL of an OpenAI-compatible API (e.g. https://api.openai.com/v1). */
  baseUrl: string;
  apiKey?: string;
  maxTokens?: number;
  /** Request timeout in ms. Default 120_000. */
  timeoutMs?: number;
  /** Injectable for tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
}

interface ChatCompletion {
  choices?: Array<{ message?: { content?: string } }>;
}

/**
 * Generation via any OpenAI-compatible chat-completions endpoint. Model-agnostic:
 * point `baseUrl` at OpenAI, a local server, a gateway, etc. Reuses the shared
 * black-box prompts so the spec-only contract is identical across providers.
 */
export class OpenAIGenerator implements TestGenerator, Completer {
  constructor(private readonly opts: OpenAIGeneratorOptions) {}

  async complete(system: string, user: string): Promise<string> {
    const f = this.opts.fetchImpl ?? fetch;
    const url = `${this.opts.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (this.opts.apiKey) headers.authorization = `Bearer ${this.opts.apiKey}`;

    const res = await f(url, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(this.opts.timeoutMs ?? 120_000),
      body: JSON.stringify({
        model: this.opts.model,
        max_tokens: this.opts.maxTokens ?? 16000,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`OpenAI-compatible provider HTTP ${res.status}: ${body.slice(0, 500)}`);
    }

    const data = (await res.json()) as ChatCompletion;
    return data.choices?.[0]?.message?.content ?? '';
  }

  async generate(req: GenerationRequest): Promise<GenerationResult> {
    const text = await this.complete(loadSystemPrompt(req.mode, req.language), buildUserContent(req));
    const preferredLang = req.language ? getLanguageAdapter(req.language).codeFenceLang : 'ts';
    return { mode: req.mode, unit: req.unit, testCode: extractTestCode(text, preferredLang), raw: text };
  }
}
