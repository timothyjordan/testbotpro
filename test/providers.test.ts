import { describe, expect, it } from 'vitest';
import { AnthropicGenerator } from '../src/generate/providers/anthropic.js';
import { readProviderSpecFromEnv, resolveProvider } from '../src/generate/providers/resolve.js';
import type { ProviderId } from '../src/generate/providers/types.js';

describe('readProviderSpecFromEnv', () => {
  it('defaults to anthropic when nothing is set', () => {
    expect(readProviderSpecFromEnv({}).id).toBe('anthropic');
  });

  it('parses a full spec from env', () => {
    const spec = readProviderSpecFromEnv({
      TESTBOTPRO_PROVIDER: 'openai',
      TESTBOTPRO_MODEL: 'some-model',
      TESTBOTPRO_BASE_URL: 'https://example.com/v1',
      TESTBOTPRO_API_KEY: 'k',
      TESTBOTPRO_MAX_TOKENS: '1234',
    });
    expect(spec).toMatchObject({
      id: 'openai',
      model: 'some-model',
      baseUrl: 'https://example.com/v1',
      apiKey: 'k',
      maxTokens: 1234,
    });
  });
});

describe('resolveProvider', () => {
  it('constructs the Anthropic provider WITHOUT requiring a key (lazy client)', () => {
    const provider = resolveProvider({ id: 'anthropic' });
    expect(provider).toBeInstanceOf(AnthropicGenerator);
  });

  it('defaults to the Anthropic provider', () => {
    // process.env.TESTBOTPRO_PROVIDER is not set in the test environment.
    expect(resolveProvider()).toBeInstanceOf(AnthropicGenerator);
  });

  it('throws a helpful error for an unknown provider id', () => {
    expect(() => resolveProvider({ id: 'nope' as ProviderId })).toThrow(
      /unknown generation provider/i,
    );
  });
});
