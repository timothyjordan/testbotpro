import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { capFindingsConfidence } from '../harness/capabilities.js';
import { renderFindingsMarkdown } from '../report/markdown.js';
import { renderSarif } from '../report/sarif.js';
import { runGeneratedTest, type TestRunResult } from '../sandbox/execute.js';
import { triage } from '../triage/mechanical.js';
import { readManifest } from './manifest.js';
import { buildObservations } from './observe.js';
import type { JudgeResult, JudgeUnitResult } from './types.js';

export interface JudgeOptions {
  work: string;
  /** Reproduction runs against the implementation (kills flaky failures). Default 3. */
  reproduce?: number;
  /**
   * Confidence ceiling for findings, used when generation had no structural
   * barrier (the in-agent main-agent fallback). 1 (default) means no cap.
   */
  confidenceCap?: number;
}

/**
 * Deterministic, NO KEY. Execute the produced tests against the real
 * implementation in the two-process sandbox (N times for reproduction), run
 * mechanical triage, and emit findings as Markdown + JSON + SARIF into the work
 * dir. A failing, reproduced test is a candidate bug.
 */
export async function runJudge(opts: JudgeOptions): Promise<JudgeResult> {
  const manifest = await readManifest(opts.work);
  const reproduce = opts.reproduce ?? 3;
  const units: JudgeUnitResult[] = [];

  for (const u of manifest.units) {
    const testPathAbs = join(opts.work, u.testPath);
    if (!existsSync(testPathAbs)) {
      units.push({ unit: u.unit, mode: u.mode, impl: u.impl, findings: [], testsPresent: false });
      continue;
    }
    const testCode = await readFile(testPathAbs, 'utf8');
    const specText = await readFile(u.spec, 'utf8');

    const runs: TestRunResult[] = [];
    for (let i = 0; i < reproduce; i++) {
      runs.push(await runGeneratedTest({ testCode, subjectPath: u.impl }));
    }
    const notes = seedLint(testCode);
    const findings = capFindingsConfidence(
      triage({ unit: u.unit, observations: buildObservations(runs), testCode, specText }),
      opts.confidenceCap ?? 1,
    ).map((f, i) => ({
      ...f,
      mode: u.mode,
      id: `${u.unit}.${u.mode}.${i}`,
      ...(notes.length > 0 ? { notes } : {}),
    }));
    units.push({ unit: u.unit, mode: u.mode, impl: u.impl, findings, testsPresent: true });
  }

  const findings = units.flatMap((u) => u.findings);
  const markdown = renderFindingsMarkdown(findings);
  await writeFile(join(opts.work, 'findings.md'), markdown, 'utf8');
  await writeFile(join(opts.work, 'findings.json'), JSON.stringify({ units }, null, 2), 'utf8');
  await writeFile(
    join(opts.work, 'findings.sarif'),
    JSON.stringify(renderSarif(units), null, 2),
    'utf8',
  );

  console.log(markdown);
  return { units, findings };
}

/**
 * Determinism lint for property tests: an `fc.assert` without a fixed `seed`
 * can produce a different counterexample (or none) on each reproduction run.
 * The flake demotion already protects the gate; this note explains WHY a
 * property finding may have demoted.
 */
function seedLint(testCode: string): string[] {
  if (/\bfc\.assert\s*\(/.test(testCode) && !/\bseed\s*:/.test(testCode)) {
    return ['fc.assert without a fixed seed — property runs are not reproducible'];
  }
  return [];
}
