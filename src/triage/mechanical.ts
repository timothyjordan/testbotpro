import type { CaseObservation, Classification, Finding, SpecFidelity } from './types.js';

export interface TriageInput {
  unit: string;
  observations: CaseObservation[];
  /** The generated test source, used for the spec-fidelity lint. */
  testCode: string;
  /** Concatenated spec claim text, used for the spec-fidelity lint. */
  specText: string;
}

/**
 * Stage-1 mechanical triage (no model). A finding only survives if a generated
 * test ACTUALLY fails against the implementation (fail-then-explain), and we
 * grade it by reproduction stability and spec fidelity:
 *
 *   - failed in every run  -> candidate-bug
 *   - self-failing assertion -> test-wrong (demoted; the test is broken, not the subject)
 *   - mixed pass/fail      -> flaky (demoted)
 *   - passed in every run  -> not a finding
 *
 * This is what stops the tool from drowning the user in noise.
 */
export function triage(input: TriageInput): Finding[] {
  const fidelity = specFidelityLint(input.testCode, input.specText);
  const findings: Finding[] = [];

  for (const obs of input.observations) {
    const totalRuns = obs.statuses.length;
    const failedRuns = obs.statuses.filter((s) => s === 'failed').length;
    if (totalRuns === 0 || failedRuns === 0) continue; // passed -> not a finding

    const stable = failedRuns === totalRuns;
    const classification: Classification = !stable
      ? 'flaky'
      : isSelfFailingAssertion(obs.failureMessage) || isMatcherCrash(obs.failureMessage)
        ? 'test-wrong'
        : 'candidate-bug';
    const confidence =
      classification === 'candidate-bug'
        ? 1 * (fidelity.unsupportedLiterals.length === 0 ? 1 : 0.7)
        : classification === 'test-wrong'
          ? 0.2
          : 0.15;

    findings.push({
      unit: input.unit,
      testName: obs.name,
      classification,
      failedRuns,
      totalRuns,
      failureMessage: obs.failureMessage,
      specFidelity: fidelity,
      confidence: round2(confidence),
    });
  }

  return findings;
}

const EXPECTED_VS_ACTUAL_RE =
  /expected (.+) to (?:strictly equal|deeply equal|equal|be) (.+?)(?:\s*\/\/.*)?$/;

/**
 * Test-sanity check: the assertion runner prints `expected <actual> to be
 * <expected>`. When both sides print IDENTICALLY yet the matcher failed, the
 * comparison can never pass against any implementation — the test constructed a
 * fresh identity (a new Symbol(), object, or array literal) inside the matcher
 * and compared by reference. That is a broken test, not a subject bug, so it is
 * demoted to `test-wrong` instead of polluting the candidate-bug list.
 */
export function isSelfFailingAssertion(failureMessage: string | undefined): boolean {
  if (!failureMessage) return false;
  const firstLine = failureMessage.split('\n', 1)[0] ?? '';
  const m = EXPECTED_VS_ACTUAL_RE.exec(firstLine);
  if (!m) return false;
  return m[1]!.trim() === m[2]!.trim();
}

const NON_ASSERTION_ERROR_RE = /^(?!AssertionError\b)[A-Z]\w*Error\b/;
const ASSERTION_LIB_FRAME_RE = /node_modules[\\/](?:\.pnpm[\\/])?(?:chai|@vitest)/;

/**
 * Test-sanity check: a non-assertion error (TypeError, RangeError, ...) whose
 * FIRST stack frame is inside the assertion library means the matcher itself
 * crashed — e.g. chai's parsePath on `toHaveProperty('')`. The subject was
 * never meaningfully compared, so this is a broken test, not a candidate bug.
 * A TypeError whose first frame is in the test or subject is the opposite: the
 * code under test crashed, which IS a finding, so it is left alone.
 */
export function isMatcherCrash(failureMessage: string | undefined): boolean {
  if (!failureMessage) return false;
  const lines = failureMessage.split('\n');
  if (!NON_ASSERTION_ERROR_RE.test(lines[0]?.trim() ?? '')) return false;
  const firstFrame = lines.find((l) => l.trim().startsWith('at '));
  if (!firstFrame) return false;
  return ASSERTION_LIB_FRAME_RE.test(firstFrame);
}

const ASSERTION_RE = /\.(?:toBe|toEqual|toStrictEqual|toBeCloseTo)\(\s*([^),]+?)\s*[),]/g;

/**
 * Coarse spec-fidelity lint: pull the literal values the test asserts on and
 * flag any that never appear in the spec text. A bug-catching test asserts the
 * SPEC's expected value (supported); a test that merely encodes implementation
 * behavior tends to assert values absent from the spec (unsupported). This is a
 * confidence signal in M0, not a gate.
 */
export function specFidelityLint(testCode: string, specText: string): SpecFidelity {
  const spec = specText.toLowerCase();
  const asserted: string[] = [];
  const unsupported: string[] = [];

  for (const match of testCode.matchAll(ASSERTION_RE)) {
    const literal = normalizeLiteral(match[1]!);
    if (literal === undefined) continue; // not a simple literal (identifier/object/...)
    asserted.push(literal.display);
    if (!literalAppearsInSpec(literal, spec)) unsupported.push(literal.display);
  }

  return { assertedLiterals: dedupe(asserted), unsupportedLiterals: dedupe(unsupported) };
}

interface NormalizedLiteral {
  kind: 'number' | 'string' | 'boolean' | 'null';
  value: string;
  display: string;
}

function normalizeLiteral(raw: string): NormalizedLiteral | undefined {
  const t = raw.trim();
  if (/^-?\d+(\.\d+)?$/.test(t)) return { kind: 'number', value: t, display: t };
  const str = /^'([^']*)'$|^"([^"]*)"$|^`([^`]*)`$/.exec(t);
  if (str) {
    const value = str[1] ?? str[2] ?? str[3] ?? '';
    return { kind: 'string', value, display: JSON.stringify(value) };
  }
  if (t === 'true' || t === 'false') return { kind: 'boolean', value: t, display: t };
  if (t === 'null') return { kind: 'null', value: t, display: t };
  return undefined;
}

function literalAppearsInSpec(literal: NormalizedLiteral, specLower: string): boolean {
  if (literal.kind === 'boolean' || literal.kind === 'null') return true; // too generic to flag
  if (literal.kind === 'string') {
    return literal.value.length === 0 || specLower.includes(literal.value.toLowerCase());
  }
  return specLower.includes(literal.value); // number
}

function dedupe(xs: string[]): string[] {
  return [...new Set(xs)];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
