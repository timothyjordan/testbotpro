import { describe, expect, it } from 'vitest';
import { specFidelityLint, triage } from '../src/triage/mechanical.js';
import { renderFindingsMarkdown } from '../src/report/markdown.js';
import type { CaseObservation } from '../src/triage/types.js';

const SPEC =
  'return min, for example 0, when the value is below min. never return a value outside the range.';

function obs(name: string, statuses: Array<'passed' | 'failed'>, msg?: string): CaseObservation {
  return { name, statuses, failureMessage: msg };
}

describe('triage (mechanical)', () => {
  it('classifies a stable failing test as a candidate bug', () => {
    const findings = triage({
      unit: 'clamp',
      observations: [obs('clamps below min', ['failed', 'failed', 'failed'], 'expected 0, got -3')],
      testCode: `expect(clamp(-3,0,10)).toBe(0)`,
      specText: SPEC,
    });
    expect(findings).toHaveLength(1);
    expect(findings[0]?.classification).toBe('candidate-bug');
    expect(findings[0]?.confidence).toBe(1);
    expect(findings[0]?.failureMessage).toMatch(/expected 0/);
  });

  it('demotes a mixed pass/fail test to flaky with low confidence', () => {
    const findings = triage({
      unit: 'clamp',
      observations: [obs('sometimes', ['failed', 'passed', 'failed'])],
      testCode: `expect(x).toBe(1)`,
      specText: SPEC,
    });
    expect(findings[0]?.classification).toBe('flaky');
    expect(findings[0]?.confidence).toBeLessThan(0.3);
  });

  it('does not report a test that always passes', () => {
    const findings = triage({
      unit: 'clamp',
      observations: [obs('ok', ['passed', 'passed', 'passed'])],
      testCode: `expect(x).toBe(1)`,
      specText: SPEC,
    });
    expect(findings).toHaveLength(0);
  });

  it('lowers confidence when the asserted value is absent from the spec', () => {
    const findings = triage({
      unit: 'f',
      observations: [obs('weird', ['failed', 'failed', 'failed'])],
      testCode: `expect(f()).toBe(8675309)`, // not in spec
      specText: SPEC,
    });
    expect(findings[0]?.confidence).toBeLessThan(1);
    expect(findings[0]?.specFidelity.unsupportedLiterals).toContain('8675309');
  });
});

describe('specFidelityLint', () => {
  it('extracts asserted literals and flags unsupported ones', () => {
    const r = specFidelityLint(`expect(a).toBe(0); expect(b).toEqual('min'); expect(c).toBe(42)`, SPEC);
    expect(r.assertedLiterals).toEqual(expect.arrayContaining(['0', '"min"', '42']));
    expect(r.unsupportedLiterals).toContain('42'); // 42 not in spec
    expect(r.unsupportedLiterals).not.toContain('"min"'); // 'min' is in spec
  });
});

describe('renderFindingsMarkdown', () => {
  it('renders candidate bugs and a flaky section', () => {
    const findings = triage({
      unit: 'clamp',
      observations: [
        obs('real bug', ['failed', 'failed', 'failed'], 'expected 0, got -3'),
        obs('flaky one', ['failed', 'passed', 'failed']),
      ],
      testCode: `expect(clamp(-3,0,10)).toBe(0)`,
      specText: SPEC,
    });
    const md = renderFindingsMarkdown(findings);
    expect(md).toMatch(/1\*\* candidate bug/);
    expect(md).toMatch(/real bug/);
    expect(md).toMatch(/Flaky/);
  });
});
