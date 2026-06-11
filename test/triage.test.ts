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

describe('test sanity (matcher crashes)', () => {
  // Verbatim shape of the round-2 dogfood false positive: chai's parsePath
  // crashed on toHaveProperty('') — a TypeError born inside the assertion
  // library, not the subject.
  const CHAI_CRASH_MSG =
    "TypeError: Cannot read properties of null (reading 'map')\n" +
    '    at parsePath (file:///Users/x/node_modules/.pnpm/chai@6.2.2/node_modules/chai/index.js:1316:16)\n' +
    '    at Object.getPathInfo (file:///Users/x/node_modules/.pnpm/chai@6.2.2/node_modules/chai/index.js:1353:18)\n' +
    '    at getValue (file:///Users/x/node_modules/.pnpm/chai@6.2.2/node_modules/chai/index.js:1360:1)';
  // Control: the SUBJECT crashed on a spec-valid input — a genuine candidate
  // bug. The throw originates in the test/subject frames, not the library.
  const SUBJECT_CRASH_MSG =
    "TypeError: Cannot read properties of undefined (reading 'score')\n" +
    '    at summarize (/tmp/.tmp-testbotpro/abc/generated.test.ts:12:18)\n' +
    '    at /tmp/.tmp-testbotpro/abc/generated.test.ts:30:5';
  // Control: an ordinary assertion failure routed through library frames must
  // not be demoted; the first line is an AssertionError with a real diff.
  const PLAIN_ASSERTION_MSG =
    "AssertionError: expected 'a' to be 'b' // Object.is equality\n" +
    '    at file:///Users/x/node_modules/.pnpm/@vitest+runner@4.1.8/node_modules/@vitest/runner/dist/chunk.js:302:11';

  function findingsFor(msg: string) {
    return triage({
      unit: 'u',
      observations: [obs('case', ['failed', 'failed'], msg)],
      testCode: `expect(x).toBe(y)`,
      specText: SPEC,
    });
  }

  it('demotes a TypeError originating inside the assertion library to test-wrong', () => {
    const findings = findingsFor(CHAI_CRASH_MSG);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.classification).toBe('test-wrong');
    expect(findings[0]?.confidence).toBeLessThan(0.8);
  });

  it('keeps a TypeError thrown by the subject/test as candidate-bug (control)', () => {
    const findings = findingsFor(SUBJECT_CRASH_MSG);
    expect(findings[0]?.classification).toBe('candidate-bug');
  });

  it('keeps an ordinary AssertionError as candidate-bug even with library frames (control)', () => {
    const findings = findingsFor(PLAIN_ASSERTION_MSG);
    expect(findings[0]?.classification).toBe('candidate-bug');
  });

  it('keeps a fast-check property failure as candidate-bug (not a matcher crash)', () => {
    // The shape fast-check produces when a seeded property finds a counterexample.
    const FC_MSG =
      'Error: Property failed after 3 tests\n' +
      '{ seed: 42, path: "2:0:0", endOnFailure: true }\n' +
      'Counterexample: [60,0,10]\n' +
      'Shrunk 2 time(s)\n' +
      'Got error: Property failed by returning false\n' +
      '    at buildError (file:///x/node_modules/.pnpm/fast-check@4.8.0/node_modules/fast-check/lib/esm/check/runner/utils/RunDetailsFormatter.js:131:15)\n' +
      '    at asyncThrowIfFailed (file:///x/node_modules/.pnpm/fast-check@4.8.0/node_modules/fast-check/lib/esm/check/runner/utils/RunDetailsFormatter.js:152:11)';
    const findings = findingsFor(FC_MSG);
    expect(findings[0]?.classification).toBe('candidate-bug');
  });

  it('matcher-crash findings never block the gate', async () => {
    const { shouldFail } = await import('../src/pipeline/gate.js');
    expect(shouldFail(findingsFor(CHAI_CRASH_MSG))).toBe(false);
  });
});

describe('per-case spec-fidelity attribution', () => {
  // Test A asserts a literal absent from the spec; test B's assertion is clean.
  // A's dirt must not drag B's confidence down.
  const TEST_CODE = `
import { describe, it, expect } from 'vitest';
import { f } from '@subject';
describe('f', () => {
  it('asserts an unsupported literal', () => {
    expect(f(1)).toBe(8675309);
  });
  it('asserts the spec boundary cleanly', () => {
    const min = 0;
    expect(f(-3)).toBe(min);
  });
});
`;

  it('lints each failing case against its own it() block only', () => {
    const findings = triage({
      unit: 'f',
      observations: [
        obs('f asserts an unsupported literal', ['failed', 'failed'], 'expected 1 to be 8675309'),
        obs('f asserts the spec boundary cleanly', ['failed', 'failed'], 'expected -3 to be 0'),
      ],
      testCode: TEST_CODE,
      specText: SPEC,
    });
    const dirty = findings.find((f) => f.testName.includes('unsupported'))!;
    const clean = findings.find((f) => f.testName.includes('cleanly'))!;

    expect(dirty.specFidelity.unsupportedLiterals).toContain('8675309');
    expect(dirty.confidence).toBe(0.7);

    expect(clean.specFidelity.unsupportedLiterals).toHaveLength(0);
    expect(clean.confidence).toBe(1);
  });

  it('matches nested describe titles by it-title suffix', () => {
    const findings = triage({
      unit: 'f',
      observations: [
        obs('f asserts the spec boundary cleanly', ['failed', 'failed'], 'x'),
      ],
      testCode: TEST_CODE,
      specText: SPEC,
    });
    expect(findings[0]!.specFidelity.unsupportedLiterals).toHaveLength(0);
  });

  it('falls back to file-level fidelity when no block matches (it.each)', () => {
    const eachCode = `
import { describe, it, expect } from 'vitest';
import { f } from '@subject';
describe('f', () => {
  it.each([1, 2])('case %s', (n) => {
    expect(f(n)).toBe(8675309);
  });
});
`;
    const findings = triage({
      unit: 'f',
      observations: [obs('f case 1', ['failed', 'failed'], 'boom')],
      testCode: eachCode,
      specText: SPEC,
    });
    // No block named "case 1" exists; the file-level lint (dirty) applies.
    expect(findings[0]!.specFidelity.unsupportedLiterals).toContain('8675309');
    expect(findings[0]!.confidence).toBe(0.7);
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
