import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { composeConfidence } from '../classify/confidence.js';
import { parseVerdict } from '../classify/provider.js';
import {
  type ClassifyOutcome,
  type ClassifyRequestFile,
  classifierVerdictSchema,
} from '../classify/types.js';
import { renderFindingsMarkdown } from '../report/markdown.js';
import { renderSarif } from '../report/sarif.js';
import type { ClassifierResult, Finding } from '../triage/types.js';
import { recordCatches } from './catches.js';
import { atomicWriteFile, resolveInside } from './paths.js';
import type { JudgeResult, JudgeUnitResult } from './types.js';

export interface ReportOptions {
  work: string;
  /** Confidence bar a finding must clear to be logged as a catch. */
  gateConfidence?: number;
}

/**
 * Deterministic, NO KEY. Merge classification verdicts into the judged
 * findings: validate each response, compose stage-3 confidence (reproduction ×
 * fidelity × classifier × claim authority), and rewrite
 * findings.{md,json,sarif}. Findings with no response keep their mechanical
 * classification untouched, so skipping classify/report entirely preserves the
 * stage-1 behavior. The composed confidence never RISES above the finding's
 * stage-1 value — an advisory-mode confidence cap survives composition.
 */
export async function runReport(opts: ReportOptions): Promise<JudgeResult> {
  const judgePath = join(opts.work, 'judge.json');
  const findingsPath = join(opts.work, 'findings.json');
  const sourcePath = existsSync(judgePath) ? judgePath : findingsPath;
  if (!existsSync(sourcePath)) {
    throw new Error(`no findings.json in ${opts.work}: run judge first`);
  }
  const { units } = JSON.parse(await readFile(sourcePath, 'utf8')) as {
    units: JudgeUnitResult[];
  };

  for (const unit of units) {
    unit.findings = await Promise.all(unit.findings.map((f) => mergeVerdict(opts.work, f)));
  }

  const findings = units.flatMap((u) => u.findings);
  const markdown = renderFindingsMarkdown(findings);
  await writeFile(join(opts.work, 'findings.md'), markdown, 'utf8');
  await atomicWriteFile(findingsPath, JSON.stringify({ units }, null, 2));
  await writeFile(
    join(opts.work, 'findings.sarif'),
    JSON.stringify(renderSarif(units), null, 2),
    'utf8',
  );

  // Track gate-worthy findings (post-classification, so a later demotion to
  // spec-ambiguity/test-wrong never gets logged as a catch) in the persistent
  // catch log, keyed so re-running report never double-counts.
  const newCatches = await recordCatches(opts.work, findings, {
    gateConfidence: opts.gateConfidence,
  });
  if (newCatches.length > 0) {
    console.log(
      `${newCatches.length} new catch(es) your regular test suite never ran; ` +
        `see ${join(opts.work, 'catches.md')}`,
    );
  }

  console.log(markdown);
  return { units, findings };
}

async function mergeVerdict(work: string, finding: Finding): Promise<Finding> {
  if (finding.classification !== 'candidate-bug' || !finding.id) return finding;

  const requestPath = resolveInside(join(work, 'classify', 'requests'), `${finding.id}.json`);
  if (!existsSync(requestPath)) return finding;
  const request = JSON.parse(await readFile(requestPath, 'utf8')) as ClassifyRequestFile;

  const responsePath = resolveInside(work, request.responsePath);
  if (!existsSync(responsePath)) return finding; // not classified -> mechanical stands

  const outcome = parseResponseFile(await readFile(responsePath, 'utf8'), request);
  const claimAuthority =
    outcome.status === 'ok' && outcome.verdict.violatedClaimId !== null
      ? (request.claims.find((c) => c.id === outcome.verdict.violatedClaimId)?.authority ?? null)
      : null;

  const composed = composeConfidence({
    failedRuns: finding.failedRuns,
    totalRuns: finding.totalRuns,
    cleanFidelity: finding.specFidelity.unsupportedLiterals.length === 0,
    outcome,
    claimAuthority,
  });

  const classifier: ClassifierResult =
    outcome.status === 'ok'
      ? {
          status: 'ok',
          classification: outcome.verdict.classification,
          violatedClaimId: outcome.verdict.violatedClaimId,
          rationale: outcome.verdict.rationale,
          confidence: outcome.verdict.confidence,
        }
      : { status: 'invalid', reason: outcome.reason };

  return {
    ...finding,
    classification: composed.classification,
    // Composition refines downward only; the stage-1 ceiling (incl. any
    // advisory-mode cap already applied by judge) is preserved.
    confidence: Math.min(composed.confidence, finding.confidence),
    classifier,
  };
}

/**
 * A response file may contain either a serialized ClassifyOutcome (written by
 * `classify --provider`) or a bare verdict JSON (written by a host agent
 * following the in-agent handshake). Both are validated before use.
 */
function parseResponseFile(content: string, request: ClassifyRequestFile): ClassifyOutcome {
  try {
    const parsed = JSON.parse(content) as { status?: string; verdict?: unknown; reason?: string };
    if (parsed.status === 'invalid') {
      return { status: 'invalid', reason: parsed.reason ?? 'recorded as invalid' };
    }
    if (parsed.status === 'ok' && parsed.verdict !== undefined) {
      const verdict = classifierVerdictSchema.safeParse(parsed.verdict);
      if (!verdict.success) {
        return { status: 'invalid', reason: `wrapped verdict failed validation: ${verdict.error.message}` };
      }
      return parseVerdict(JSON.stringify(verdict.data), request);
    }
  } catch {
    // fall through to raw parsing
  }
  return parseVerdict(content, request);
}
