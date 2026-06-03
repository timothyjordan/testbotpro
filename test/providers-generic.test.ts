import { describe, expect, it, vi } from 'vitest';
import { OpenAIGenerator } from '../src/generate/providers/openai.js';
import { CommandGenerator } from '../src/generate/providers/command.js';
import { resolveProvider } from '../src/generate/providers/resolve.js';
import type { GenerationRequest } from '../src/generate/types.js';

const REQ: GenerationRequest = {
  unit: 'clamp',
  mode: 'adversarial',
  specText: 'returns min when below min',
  facade: 'export declare function clamp(v: number): number;',
};

describe('OpenAIGenerator', () => {
  it('posts to /chat/completions and extracts the test code', async () => {
    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;
    const fakeFetch = vi.fn(async (url: string, init: RequestInit) => {
      capturedUrl = url;
      capturedInit = init;
      return {
        ok: true,
        json: async () => ({ choices: [{ message: { content: '```ts\nconst a = 1;\n```' } }] }),
      };
    }) as unknown as typeof fetch;

    const gen = new OpenAIGenerator({
      model: 'some-model',
      baseUrl: 'https://example.com/v1/',
      apiKey: 'k',
      fetchImpl: fakeFetch,
    });
    const r = await gen.generate(REQ);

    expect(r.testCode).toBe('const a = 1;');
    expect(capturedUrl).toBe('https://example.com/v1/chat/completions');
    const headers = capturedInit!.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer k');
    const body = JSON.parse(capturedInit!.body as string);
    expect(body.model).toBe('some-model');
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[1].role).toBe('user');
    expect(body.messages[1].content).toMatch(/returns min when below min/);
  });

  it('throws on a non-ok HTTP response', async () => {
    const fakeFetch = vi.fn(async () => ({
      ok: false,
      status: 500,
      text: async () => 'boom',
    })) as unknown as typeof fetch;
    const gen = new OpenAIGenerator({ model: 'm', baseUrl: 'https://x', fetchImpl: fakeFetch });
    await expect(gen.generate(REQ)).rejects.toThrow(/HTTP 500/);
  });
});

describe('CommandGenerator', () => {
  it('pipes the prompt to a command and extracts its stdout (injected runner)', async () => {
    let receivedInput = '';
    const gen = new CommandGenerator({
      command: 'fake',
      runner: async (_cmd, input) => {
        receivedInput = input;
        return { stdout: '```ts\nconst b = 2;\n```', stderr: '', code: 0 };
      },
    });
    const r = await gen.generate(REQ);
    expect(r.testCode).toBe('const b = 2;');
    expect(receivedInput).toMatch(/returns min when below min/); // prompt reached the command
  });

  it('throws when the command exits non-zero', async () => {
    const gen = new CommandGenerator({
      command: 'fake',
      runner: async () => ({ stdout: '', stderr: 'nope', code: 3 }),
    });
    await expect(gen.generate(REQ)).rejects.toThrow(/exited 3/);
  });

  it('runs a real shell command end-to-end', async () => {
    // node -e prints a fenced block (backticks via char codes to avoid quoting pain).
    const command = `node -e "process.stdout.write(String.fromCharCode(96,96,96)+'ts\\nconst x = 1;\\n'+String.fromCharCode(96,96,96))"`;
    const gen = new CommandGenerator({ command });
    const r = await gen.generate(REQ);
    expect(r.testCode).toBe('const x = 1;');
  }, 20_000);
});

describe('resolveProvider (generic providers)', () => {
  it('builds an OpenAI provider when configured', () => {
    expect(
      resolveProvider({ id: 'openai', baseUrl: 'https://x/v1', model: 'm' }),
    ).toBeInstanceOf(OpenAIGenerator);
  });

  it('builds a command provider when configured', () => {
    expect(resolveProvider({ id: 'command', command: 'my-llm' })).toBeInstanceOf(CommandGenerator);
  });

  it('errors clearly when required config is missing', () => {
    expect(() => resolveProvider({ id: 'openai' })).toThrow(/BASE_URL/);
    expect(() => resolveProvider({ id: 'openai', baseUrl: 'https://x' })).toThrow(/MODEL/);
    expect(() => resolveProvider({ id: 'command' })).toThrow(/GEN_COMMAND/);
  });
});
