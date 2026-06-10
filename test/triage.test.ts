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

describe('test sanity (self-failing assertions)', () => {
  // Verbatim shape of the false positive from the first a14y dogfood run: the
  // test compared against a fresh Symbol() built inside the assertion, which
  // can never pass against ANY implementation.
  const SYMBOL_MSG =
    'AssertionError: expected Symbol(unset) to be Symbol(unset) // Object.is equality\n    at /tmp/generated.test.ts:160:22';
  const OBJECT_MSG =
    'AssertionError: expected { a: 1 } to be { a: 1 } // Object.is equality\n    at /tmp/generated.test.ts:12:5';
  // A genuine subject-derived diff (the real a14y finding) must NOT be demoted.
  const REAL_MSG =
    "AssertionError: expected 'http://example.com/' to be 'http://example.com' // Object.is equality\n    at /tmp/generated.test.ts:52:24";

  function findingsFor(msg: string) {
    return triage({
      unit: 'u',
      observations: [obs('case', ['failed', 'failed'], msg)],
      testCode: `expect(x).toBe(y)`,
      specText: SPEC,
    });
  }

  it('demotes a fresh-Symbol identity comparison to test-wrong with capped confidence', () => {
    const findings = findingsFor(SYMBOL_MSG);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.classification).toBe('test-wrong');
    expect(findings[0]?.confidence).toBeLessThan(0.8);
  });

  it('demotes a fresh-object .toBe comparison to test-wrong', () => {
    const findings = findingsFor(OBJECT_MSG);
    expect(findings[0]?.classification).toBe('test-wrong');
  });

  it('keeps a genuine subject-derived diff as candidate-bug (control)', () => {
    const findings = findingsFor(REAL_MSG);
    expect(findings[0]?.classification).toBe('candidate-bug');
  });

  it('test-wrong findings never block the gate', async () => {
    const { shouldFail } = await import('../src/pipeline/gate.js');
    expect(shouldFail(findingsFor(SYMBOL_MSG))).toBe(false);
  });

  it('renders test-wrong findings in a demoted section, not as candidate bugs', () => {
    const md = renderFindingsMarkdown(findingsFor(SYMBOL_MSG));
    expect(md).toMatch(/0\*\* candidate bugs/);
    expect(md).toMatch(/test-wrong/);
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
