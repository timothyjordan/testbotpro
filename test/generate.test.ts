import { describe, expect, it } from 'vitest';
import { extractCodeBlock } from '../src/generate/extract.js';
import { buildUserContent, loadSystemPrompt } from '../src/generate/prompts.js';
import { FixtureGenerator } from '../src/generate/fixture.js';

describe('extractCodeBlock', () => {
  it('pulls a fenced ts block out of a response', () => {
    const r = extractCodeBlock("here you go\n```ts\nconst a = 1;\n```\nthanks");
    expect(r).toBe('const a = 1;');
  });

  it('handles an unlabelled fence', () => {
    expect(extractCodeBlock('```\nx\n```')).toBe('x');
  });

  it('falls back to the whole response when there is no fence', () => {
    expect(extractCodeBlock('const a = 1;')).toBe('const a = 1;');
  });
});

describe('prompt building', () => {
  it('adversarial system prompt forbids reading the implementation', () => {
    const sys = loadSystemPrompt('adversarial');
    expect(sys).toMatch(/black-box/i);
    expect(sys).toMatch(/never see the\s+implementation/i);
  });

  it('baseline system prompt encodes the keep-only-passing pathology', () => {
    const sys = loadSystemPrompt('baseline');
    expect(sys).toMatch(/keep only tests that PASS/i);
  });

  it('adversarial user content includes the spec and façade but never the impl', () => {
    const content = buildUserContent({
      unit: 'clamp',
      mode: 'adversarial',
      specText: 'returns min when below min',
      facade: 'export declare function clamp(v: number): number;',
      implementationSource: 'SHOULD NOT APPEAR',
    });
    expect(content).toMatch(/returns min when below min/);
    expect(content).toMatch(/declare function clamp/);
    expect(content).toMatch(/@subject/);
    expect(content).not.toMatch(/SHOULD NOT APPEAR/);
  });

  it('baseline user content includes the implementation', () => {
    const content = buildUserContent({
      unit: 'clamp',
      mode: 'baseline',
      implementationSource: 'function clamp(){ return 42; }',
    });
    expect(content).toMatch(/return 42/);
    expect(content).toMatch(/@subject/);
  });
});

describe('FixtureGenerator', () => {
  it('returns canned code keyed by unit:mode', async () => {
    const gen = new FixtureGenerator({ 'clamp:adversarial': 'TEST CODE' });
    const r = await gen.generate({ unit: 'clamp', mode: 'adversarial' });
    expect(r.testCode).toBe('TEST CODE');
    expect(r.mode).toBe('adversarial');
  });

  it('rejects when no fixture is present', async () => {
    const gen = new FixtureGenerator({});
    await expect(gen.generate({ unit: 'x', mode: 'baseline' })).rejects.toThrow(/no fixture/);
  });
});
