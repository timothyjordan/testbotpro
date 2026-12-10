import { describe, expect, it } from 'vitest';
import { extractTestCode } from '../src/generate/extract.js';
import { buildUserContent, loadSystemPrompt } from '../src/generate/prompts.js';
import { FixtureGenerator } from '../src/generate/fixture.js';

describe('extractTestCode', () => {
  it('pulls a fenced ts block out of a response', () => {
    const r = extractTestCode("here you go\n```ts\nconst a = 1;\n```\nthanks");
    expect(r).toBe('const a = 1;');
  });

  it('handles an unlabelled fence', () => {
    expect(extractTestCode('```\nx\n```')).toBe('x');
  });

  it('passes clean code through unchanged', () => {
    const code = "import { it } from 'vitest';\n\ndescribe('x', () => {\n  it('y', () => {});\n});";
    expect(extractTestCode(code)).toBe(code);
  });

  it('strips leading prose before unfenced code (the dogfood preamble verbatim)', () => {
    const code =
      "import { describe, it, expect } from 'vitest';\nimport { summarize } from '@subject';\n\ndescribe('summarize', () => {});";
    const raw =
      "Note: the status literal in `CheckStatus` is `'pass'`, but the `na` value is `'na'`. The spec maps status `pass` to the `passed` count.\n\nHere is the test file.\n\n" +
      code;
    expect(extractTestCode(raw)).toBe(code);
  });

  it('strips trailing prose after unfenced code', () => {
    const code = "const a = 1;\nexpect(a).toBe(1);";
    expect(extractTestCode(`${code}\n\nLet me know if you need anything else.`)).toBe(code);
  });

  it('never modifies anything between the first and last code lines', () => {
    const code =
      "import { x } from '@subject';\n// This comment reads like prose with no braces\nconst note = 'still code';\nexpect(x).toBe(note);";
    expect(extractTestCode(`Sure!\n\n${code}`)).toBe(code);
  });

  it('falls back to the whole response when nothing looks like code', () => {
    expect(extractTestCode('const a = 1;')).toBe('const a = 1;');
  });
});

describe('prompt building', () => {
  it('adversarial system prompt forbids reading the implementation', () => {
    const sys = loadSystemPrompt('adversarial');
    expect(sys).toMatch(/black-box/i);
    expect(sys).toMatch(/never see the\s+implementation/i);
  });

  it('property system prompt mandates seeded, bounded fast-check under the same barrier', () => {
    const sys = loadSystemPrompt('property');
    expect(sys).toMatch(/fast-check/);
    expect(sys).toMatch(/seed/i);
    expect(sys).toMatch(/numRuns/);
    expect(sys).toMatch(/never see the\s+implementation/i);
  });

  it('property user content includes the spec and façade but never the impl', () => {
    const content = buildUserContent({
      unit: 'clamp',
      mode: 'property',
      specText: 'returns min when below min',
      facade: 'export declare function clamp(v: number): number;',
      implementationSource: 'SHOULD NOT APPEAR',
    });
    expect(content).toMatch(/returns min when below min/);
    expect(content).toMatch(/declare function clamp/);
    expect(content).toMatch(/property-based/);
    expect(content).not.toMatch(/SHOULD NOT APPEAR/);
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

  it('e2e-http user content imports from @target and never mentions @subject', () => {
    const content = buildUserContent({
      unit: 'notes-api',
      mode: 'e2e-http',
      specText: 'users cannot read other users notes',
      facade: 'GET /notes/:id',
    });
    expect(content).toContain('Import it from the specifier `@target`.');
    expect(content).not.toContain('@subject');
  });

  it('e2e-browser user content omits the import specifier line and never mentions @subject', () => {
    const content = buildUserContent({
      unit: 'notes-ui',
      mode: 'e2e-browser',
      specText: 'shows an error banner on invalid login',
      facade: 'GET /login',
    });
    expect(content).not.toContain('Import it from the specifier');
    expect(content).not.toContain('@subject');
    expect(content).toContain("page.goto('/')");
  });

  it('e2e-cli user content imports from @cli and never mentions @subject', () => {
    const content = buildUserContent({
      unit: 'my-cli',
      mode: 'e2e-cli',
      specText: 'prints help and exits 0',
      facade: 'my-cli --help',
    });
    expect(content).toContain('Import it from the specifier `@cli`.');
    expect(content).not.toContain('@subject');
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
