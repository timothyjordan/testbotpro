import ts from 'typescript';
import type { CaseObservation, Classification, Finding, SpecFidelity } from './types.js';

export interface TriageInput {
  unit: string;
  observations: CaseObservation[];
  /** The generated test source, used for the spec-fidelity lint. */
  testCode: string;
  /** Concatenated spec claim text, used for the spec-fidelity lint. */
  specText: string;
  /** Optional language-specific test block extractor (defaults to TS/JS Vitest). */
  extractBlocks?: (testCode: string) => TestBlock[];
  /** Optional language-specific failure classifier (defaults to TS/JS Vitest). */
  classifyFailure?: (failureMessage: string | undefined) => 'environment' | 'test-wrong' | undefined;
}

/**
 * Stage-1 mechanical triage (no model). A finding only survives if a generated
 * test ACTUALLY fails against the implementation (fail-then-explain), and we
 * grade it by reproduction stability and spec fidelity:
 *
 *   - failed in every run  -> candidate-bug
 *   - module-resolution / import-load failure -> environment (demoted; a missing
 *     dependency or CJS/ESM mismatch, not a subject bug)
 *   - self-failing assertion -> test-wrong (demoted; the test is broken, not the subject)
 *   - mixed pass/fail      -> flaky (demoted)
 *   - passed in every run  -> not a finding
 *
 * This is what stops the tool from drowning the user in noise.
 */
export function triage(input: TriageInput): Finding[] {
  // Fidelity is attributed per CASE: each failing test is linted against its
  // own it() block, so an unsupported literal in an unrelated sibling test
  // cannot drag a clean finding's confidence down (and with it, the gate).
  // File-level fidelity remains the fallback when a case cannot be matched to
  // a block (it.each, templated names).
  const fileFidelity = specFidelityLint(input.testCode, input.specText);
  const blocks = (input.extractBlocks ?? extractTestBlocks)(input.testCode);
  const classifyFailure = input.classifyFailure ?? classifyFailureMessage;
  const findings: Finding[] = [];

  for (const obs of input.observations) {
    const totalRuns = obs.statuses.length;
    const failedRuns = obs.statuses.filter((s) => s === 'failed').length;
    if (totalRuns === 0 || failedRuns === 0) continue; // passed -> not a finding

    const block = matchBlock(blocks, obs.name);
    const fidelity = block ? specFidelityLint(block.text, input.specText) : fileFidelity;
    const stable = failedRuns === totalRuns;
    const classification: Classification = !stable
      ? 'flaky'
      : (classifyFailure(obs.failureMessage) ?? 'candidate-bug');
    const confidence =
      classification === 'candidate-bug'
        ? 1 * (fidelity.unsupportedLiterals.length === 0 ? 1 : 0.7)
        : classification === 'test-wrong'
          ? 0.2
          : classification === 'environment'
            ? 0.1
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

export interface TestBlock {
  /** The it()/test() title (first string argument). */
  name: string;
  /** The call expression's full source text — the lint scope for this case. */
  text: string;
}

/**
 * Split a generated test file into its it()/test() blocks via the TypeScript
 * AST. Dynamic registrations whose callee is itself a call (it.each(...)(...))
 * or whose title is not a string literal are skipped — those cases fall back
 * to file-level fidelity.
 */
export function extractTestBlocks(testCode: string): TestBlock[] {
  const sf = ts.createSourceFile(
    'generated.test.ts',
    testCode,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TS,
  );
  const blocks: TestBlock[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.arguments.length >= 1) {
      const callee = calleeRootName(node.expression);
      const title = node.arguments[0]!;
      if ((callee === 'it' || callee === 'test') && ts.isStringLiteralLike(title)) {
        blocks.push({ name: title.text, text: node.getText(sf) });
      }
    }
    node.forEachChild(visit);
  };
  visit(sf);
  return blocks;
}

/** `it` and `it.only`/`it.skip` resolve to "it"; `it.each(...)(...)` does not. */
function calleeRootName(expr: ts.Expression): string | undefined {
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression)) {
    return ts.isIdentifier(expr.name) && expr.name.text !== 'each' ? expr.expression.text : undefined;
  }
  return undefined;
}

/**
 * Runner case names are the describe titles + the it title joined with spaces,
 * so a block matches when its title IS the case name or ends it at a word
 * boundary. Ambiguity resolves to the longest title.
 */
function matchBlock(blocks: TestBlock[], caseName: string): TestBlock | undefined {
  const candidates = blocks.filter(
    (b) => caseName === b.name || caseName.endsWith(` ${b.name}`),
  );
  return candidates.sort((a, b) => b.name.length - a.name.length)[0];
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

const MODULE_RESOLUTION_RE =
  /(?:cannot find module|cannot find package|failed to load url|failed to resolve import|ERR_MODULE_NOT_FOUND|ERR_PACKAGE_PATH_NOT_EXPORTED|ERR_UNSUPPORTED_DIR_IMPORT|ERR_REQUIRE_ESM)/i;

/**
 * Environment check: a module-resolution / import-load failure means the
 * generated test could not even load a dependency (a missing peer, an
 * unexported subpath, a CJS/ESM mismatch), not that the subject misbehaved.
 * These are classified `environment` keyless, so a flaky or incomplete install
 * never masquerades as a candidate bug or burns a stage-2 classification.
 * Ambiguous runtime errors (e.g. "x is not a constructor") are intentionally
 * NOT matched here; they stay candidate-bugs for the stage-2 classifier to weigh.
 */
export function isEnvironmentError(failureMessage: string | undefined): boolean {
  if (!failureMessage) return false;
  return MODULE_RESOLUTION_RE.test(failureMessage);
}

/** Classify a JS/Vitest failure message into environment or test-wrong, or undefined for candidate-bug. */
export function classifyFailureMessage(
  failureMessage: string | undefined,
): 'environment' | 'test-wrong' | undefined {
  if (isEnvironmentError(failureMessage)) return 'environment';
  if (isSelfFailingAssertion(failureMessage) || isMatcherCrash(failureMessage)) return 'test-wrong';
  return undefined;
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
