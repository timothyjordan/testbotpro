import { describe, expect, it } from 'vitest';
import { parseSpecMarkdown } from '../src/spec/load.js';
import { parseSpecBundle } from '../src/spec/schema.js';

const SPEC = `# clamp

> Constrain a number to the inclusive range [min, max].

## Acceptance criteria
- return the value unchanged when it is within [min, max]

## Should
- return \`min\` when the value is below \`min\`
- return \`max\` when the value is above \`max\`

## Should not
- never return a value outside [min, max]
- mutate its arguments
`;

describe('parseSpecMarkdown', () => {
  const bundle = parseSpecMarkdown(SPEC);

  it('extracts the unit name and description', () => {
    expect(bundle.unit).toBe('clamp');
    expect(bundle.description).toMatch(/inclusive range/);
  });

  it('captures every bullet as a claim', () => {
    expect(bundle.claims).toHaveLength(5);
  });

  it('assigns acceptance criteria the strongest authority', () => {
    const acc = bundle.claims.find((c) => c.text.includes('unchanged'));
    expect(acc?.source).toBe('acceptance');
    expect(acc?.authority).toBe(1);
  });

  it('treats "Should" bullets as positive spec claims (authority 2)', () => {
    const pos = bundle.claims.find((c) => c.text.includes('below'));
    expect(pos?.kind).toBe('positive');
    expect(pos?.source).toBe('spec');
    expect(pos?.authority).toBe(2);
  });

  it('makes negative ("should not") expectations first-class', () => {
    const negs = bundle.claims.filter((c) => c.kind === 'negative');
    expect(negs.map((c) => c.text)).toEqual(
      expect.arrayContaining(['never return a value outside [min, max]', 'mutate its arguments']),
    );
  });

  it('classifies a prohibition bullet as negative even under a positive heading', () => {
    const negText = parseSpecMarkdown(`# f\n## Should\n- never throw for valid input\n`);
    expect(negText.claims[0]?.kind).toBe('negative');
  });

  it('classifies "## Behavior" as docs (authority 3), not gating spec authority 2', () => {
    const docSpec = parseSpecMarkdown(
      `# widget\n\n## Behavior\n- formats dates in ISO-8601\n`,
    );
    expect(docSpec.claims).toHaveLength(1);
    expect(docSpec.claims[0]?.source).toBe('docs');
    expect(docSpec.claims[0]?.authority).toBe(3);
  });

  it('produces stable, unique claim ids', () => {
    const ids = bundle.claims.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe('clamp-1');
  });

  it('throws when there is no unit heading', () => {
    expect(() => parseSpecMarkdown('- a bullet with no heading')).toThrow(/unit name/);
  });

  it('round-trips through schema validation', () => {
    expect(() => parseSpecBundle(bundle)).not.toThrow();
  });
});
