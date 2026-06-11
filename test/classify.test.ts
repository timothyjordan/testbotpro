import { describe, expect, it } from 'vitest';
import type { Completer } from '../src/generate/providers/types.js';
import { FixtureClassifier } from '../src/classify/fixture.js';
import {
  buildClassifyUserContent,
  loadClassifyPrompt,
  ProviderClassifier,
} from '../src/classify/provider.js';
import type { ClassifyRequestFile } from '../src/classify/types.js';

const REQUEST: ClassifyRequestFile = {
  findingId: 'clamp.adversarial.0',
  unit: 'clamp',
  mode: 'adversarial',
  testName: 'returns max when above max',
  specText: '# clamp\n## Must\n- returns max when the value is above max',
  claims: [
    { id: 'clamp-1', text: 'returns max when the value is above max', kind: 'positive', source: 'spec', authority: 2 },
  ],
  facade: 'export declare function clamp(value: number, min: number, max: number): number;',
  testCode: `expect(clamp(15, 0, 10)).toBe(10);`,
  failureMessage: 'AssertionError: expected 15 to be 10',
  reproduction: { failedRuns: 3, totalRuns: 3 },
  specFidelity: { assertedLiterals: ['10'], unsupportedLiterals: [] },
  responsePath: 'classify/responses/clamp.adversarial.0.json',
};

const VALID_VERDICT = JSON.stringify({
  findingId: 'clamp.adversarial.0',
  classification: 'spec-violation',
  violatedClaimId: 'clamp-1',
  rationale: 'The test encodes the claim and the diff shows the impl returning 15.',
  confidence: 0.9,
});

/** A Completer returning scripted responses in order, recording its calls. */
function scriptedCompleter(responses: string[]): Completer & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async complete(_system: string, user: string): Promise<string> {
      calls.push(user);
      return responses[Math.min(calls.length - 1, responses.length - 1)]!;
    },
  };
}

describe('classify prompt', () => {
  it('the system prompt never offers the implementation and demands bare JSON', () => {
    const sys = loadClassifyPrompt();
    expect(sys).toMatch(/never see the\s+implementation/i);
    expect(sys).toMatch(/ONLY a single JSON object/);
    expect(sys).toMatch(/spec-violation/);
  });

  it('the user content carries claims with ids and authority but no implementation', () => {
    const user = buildClassifyUserContent(REQUEST);
    expect(user).toMatch(/\[clamp-1\]/);
    expect(user).toMatch(/authority 2/);
    expect(user).toMatch(/failed 3\/3/);
    expect(user).toMatch(/expected 15 to be 10/);
  });
});

describe('ProviderClassifier', () => {
  it('accepts a valid bare-JSON verdict on the first try', async () => {
    const completer = scriptedCompleter([VALID_VERDICT]);
    const outcome = await new ProviderClassifier(completer).classify(REQUEST);
    expect(outcome.status).toBe('ok');
    if (outcome.status === 'ok') {
      expect(outcome.verdict.classification).toBe('spec-violation');
      expect(outcome.verdict.violatedClaimId).toBe('clamp-1');
    }
    expect(completer.calls).toHaveLength(1);
  });

  it('accepts a verdict wrapped in fences and prose', async () => {
    const completer = scriptedCompleter([
      `Here is my verdict:\n\`\`\`json\n${VALID_VERDICT}\n\`\`\`\nLet me know!`,
    ]);
    const outcome = await new ProviderClassifier(completer).classify(REQUEST);
    expect(outcome.status).toBe('ok');
  });

  it('retries once with the validation error, then succeeds', async () => {
    const completer = scriptedCompleter(['total garbage, no json here', VALID_VERDICT]);
    const outcome = await new ProviderClassifier(completer).classify(REQUEST);
    expect(outcome.status).toBe('ok');
    expect(completer.calls).toHaveLength(2);
    expect(completer.calls[1]).toMatch(/previous output was invalid/);
  });

  it('falls back to invalid after the retry also fails', async () => {
    const completer = scriptedCompleter(['garbage', 'still garbage']);
    const outcome = await new ProviderClassifier(completer).classify(REQUEST);
    expect(outcome.status).toBe('invalid');
    expect(completer.calls).toHaveLength(2);
  });

  it('rejects an out-of-enum classification', async () => {
    const bad = VALID_VERDICT.replace('spec-violation', 'definitely-a-bug');
    const completer = scriptedCompleter([bad, bad]);
    const outcome = await new ProviderClassifier(completer).classify(REQUEST);
    expect(outcome.status).toBe('invalid');
  });

  it('rejects a violatedClaimId that names no provided claim', async () => {
    const bad = VALID_VERDICT.replace('clamp-1', 'made-up-claim');
    const completer = scriptedCompleter([bad, bad]);
    const outcome = await new ProviderClassifier(completer).classify(REQUEST);
    expect(outcome.status).toBe('invalid');
    if (outcome.status === 'invalid') expect(outcome.reason).toMatch(/made-up-claim/);
  });

  it('rejects a findingId that does not echo the request', async () => {
    const bad = VALID_VERDICT.replace('clamp.adversarial.0', 'other.finding.7');
    const completer = scriptedCompleter([bad, bad]);
    const outcome = await new ProviderClassifier(completer).classify(REQUEST);
    expect(outcome.status).toBe('invalid');
  });

  it('accepts a null violatedClaimId for test-wrong verdicts', async () => {
    const verdict = JSON.stringify({
      findingId: 'clamp.adversarial.0',
      classification: 'test-wrong',
      violatedClaimId: null,
      rationale: 'The assertion misuses the API shown in the façade.',
      confidence: 0.8,
    });
    const outcome = await new ProviderClassifier(scriptedCompleter([verdict])).classify(REQUEST);
    expect(outcome.status).toBe('ok');
    if (outcome.status === 'ok') expect(outcome.verdict.violatedClaimId).toBeNull();
  });
});

describe('FixtureClassifier', () => {
  it('parses raw-string fixtures through the same validation', async () => {
    const classifier = new FixtureClassifier({ 'clamp.adversarial.0': VALID_VERDICT });
    const outcome = await classifier.classify(REQUEST);
    expect(outcome.status).toBe('ok');
  });

  it('reports invalid for a garbage fixture and a missing fixture', async () => {
    const classifier = new FixtureClassifier({ 'clamp.adversarial.0': 'not json at all' });
    expect((await classifier.classify(REQUEST)).status).toBe('invalid');
    const empty = new FixtureClassifier({});
    expect((await empty.classify(REQUEST)).status).toBe('invalid');
  });
});
