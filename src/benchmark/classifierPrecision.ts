import { composeConfidence } from '../classify/confidence.js';
import type { Classifier, ClassifyRequestFile } from '../classify/types.js';
import type { GenerationMode } from '../generate/types.js';
import { DEFAULT_GATE_CONFIDENCE, isBlockingClassification } from '../pipeline/gate.js';
import { buildObservations } from '../pipeline/observe.js';
import type { TestRunResult } from '../sandbox/execute.js';
import { parseSpecMarkdown } from '../spec/load.js';
import { triage } from '../triage/mechanical.js';

export interface ClassifierPrecisionScore {
  unit: string;
  mode: GenerationMode;
  /** Candidate-bug findings that are TRUE spec-violations by corpus ground truth
   *  (the generated test fails on the buggy impl and passes on the correct one). */
  groundTruthViolations: number;
  /** ...of those, how many the stage-2 classifier labeled `spec-violation`. */
  violationsLabeledCorrectly: number;
  /** Candidate-bug findings that are ground-truth wrong tests (fail on both impls). */
  groundTruthWrongTests: number;
  /** ...of those, how many the COMPOSED confidence would still let gate a CI run. */
  wrongTestsFalseBlocked: number;
}

export interface ScoreClassifierPrecisionInput {
  classifier: Classifier;
  unit: string;
  mode: GenerationMode;
  specText: string;
  facade: string;
  testCode: string;
  /** Reproduction runs against the buggy implementation. */
  buggyRuns: TestRunResult[];
  /** A single run against the correct implementation (the ground-truth oracle). */
  correctRun: TestRunResult;
  /** Confidence a wrong-test finding must clear to count as a false block. */
  gateConfidence?: number;
}

/**
 * Score the stage-2 classifier against corpus ground truth. The corpus gives
 * ground truth for free: a candidate-bug finding whose test fails on the buggy
 * implementation AND passes on the correct one is a TRUE spec-violation; one
 * that fails on both encodes a wrong test. Runs the real classifier over every
 * candidate-bug finding from the buggy runs and composes confidence exactly as
 * `report` does, so the false-block count reflects what would actually reach
 * the CI gate.
 */
export async function scoreClassifierPrecision(
  input: ScoreClassifierPrecisionInput,
): Promise<ClassifierPrecisionScore> {
  const claims = parseSpecMarkdown(input.specText).claims;
  const findings = triage({
    unit: input.unit,
    observations: buildObservations(input.buggyRuns),
    testCode: input.testCode,
    specText: input.specText,
  });
  const gateConfidence = input.gateConfidence ?? DEFAULT_GATE_CONFIDENCE;

  const score: ClassifierPrecisionScore = {
    unit: input.unit,
    mode: input.mode,
    groundTruthViolations: 0,
    violationsLabeledCorrectly: 0,
    groundTruthWrongTests: 0,
    wrongTestsFalseBlocked: 0,
  };

  for (const [i, f] of findings.entries()) {
    if (f.classification !== 'candidate-bug') continue;
    const correctCase = input.correctRun.cases.find((c) => c.name === f.testName);
    const isGroundTruthViolation = correctCase?.status === 'passed';

    const request: ClassifyRequestFile = {
      findingId: `${input.unit}.${input.mode}.${i}`,
      unit: input.unit,
      mode: input.mode,
      testName: f.testName,
      specText: input.specText,
      claims,
      facade: input.facade,
      testCode: input.testCode,
      failureMessage: f.failureMessage,
      reproduction: { failedRuns: f.failedRuns, totalRuns: f.totalRuns },
      specFidelity: f.specFidelity,
      responsePath: '',
    };
    const outcome = await input.classifier.classify(request);
    const claimAuthority =
      outcome.status === 'ok' && outcome.verdict.violatedClaimId !== null
        ? (claims.find((c) => c.id === outcome.verdict.violatedClaimId)?.authority ?? null)
        : null;
    const composed = composeConfidence({
      failedRuns: f.failedRuns,
      totalRuns: f.totalRuns,
      cleanFidelity: f.specFidelity.unsupportedLiterals.length === 0,
      outcome,
      claimAuthority,
    });

    if (isGroundTruthViolation) {
      score.groundTruthViolations++;
      if (outcome.status === 'ok' && outcome.verdict.classification === 'spec-violation') {
        score.violationsLabeledCorrectly++;
      }
    } else {
      score.groundTruthWrongTests++;
      if (isBlockingClassification(composed.classification, composed.confidence, gateConfidence)) {
        score.wrongTestsFalseBlocked++;
      }
    }
  }

  return score;
}

export interface ClassifierPrecisionSummary {
  mode: GenerationMode;
  groundTruthViolations: number;
  /** Fraction of ground-truth violations the classifier labeled `spec-violation`. */
  precision: number;
  groundTruthWrongTests: number;
  /** Fraction of ground-truth wrong tests whose composed confidence would gate. */
  falseBlockRate: number;
}

export function summarizeClassifierPrecision(
  mode: GenerationMode,
  scores: ClassifierPrecisionScore[],
): ClassifierPrecisionSummary {
  const groundTruthViolations = scores.reduce((acc, s) => acc + s.groundTruthViolations, 0);
  const violationsLabeledCorrectly = scores.reduce(
    (acc, s) => acc + s.violationsLabeledCorrectly,
    0,
  );
  const groundTruthWrongTests = scores.reduce((acc, s) => acc + s.groundTruthWrongTests, 0);
  const wrongTestsFalseBlocked = scores.reduce((acc, s) => acc + s.wrongTestsFalseBlocked, 0);

  return {
    mode,
    groundTruthViolations,
    precision:
      groundTruthViolations === 0
        ? 0
        : round3(violationsLabeledCorrectly / groundTruthViolations),
    groundTruthWrongTests,
    falseBlockRate:
      groundTruthWrongTests === 0 ? 0 : round3(wrongTestsFalseBlocked / groundTruthWrongTests),
  };
}

export interface ClassifierPrecisionReportInput {
  corpus: string;
  summaries: ClassifierPrecisionSummary[];
}

/** Render the classifier-precision report — how well stage-2 agrees with corpus ground truth. */
export function renderClassifierPrecisionReport(input: ClassifierPrecisionReportInput): string {
  const lines: string[] = [];
  lines.push(`# testbotpro classifier-precision benchmark — ${input.corpus}`, '');
  lines.push(
    '| mode | ground-truth violations | precision | ground-truth wrong tests | false-block rate |',
  );
  lines.push(
    '|------|--------------------------|-----------|---------------------------|-------------------|',
  );
  for (const s of input.summaries) {
    lines.push(
      `| ${s.mode} | ${s.groundTruthViolations} | ${pct(s.precision)} | ` +
        `${s.groundTruthWrongTests} | ${pct(s.falseBlockRate)} |`,
    );
  }
  lines.push('');

  const adv = input.summaries.find((s) => s.mode === 'adversarial');
  if (adv && (adv.groundTruthViolations > 0 || adv.groundTruthWrongTests > 0)) {
    lines.push(
      `> **Classifier precision:** against corpus ground truth, the stage-2 classifier correctly ` +
        `labeled **${pct(adv.precision)}** of true spec-violations from the adversarial suite, and ` +
        `would let **${pct(adv.falseBlockRate)}** of wrong tests gate a CI run.`,
    );
  }

  return lines.join('\n');
}

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
