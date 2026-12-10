import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ClassifyRequestFile } from '../classify/types.js';
import { capFindingsConfidence, getCapabilities } from '../harness/capabilities.js';
import { DEFAULT_LANGUAGE_ID, getLanguageAdapter } from '../languages/registry.js';
import { seedLint } from '../languages/typescript.js';
import { renderFindingsMarkdown } from '../report/markdown.js';
import { renderSarif } from '../report/sarif.js';
import { findProjectRoot, sanitizeFailureMessage, type TestRunResult } from '../sandbox/execute.js';
import { runGeneratedBrowserTest } from '../sandbox/executeBrowser.js';
import { runGeneratedCLITest } from '../sandbox/executeCLI.js';
import { runGeneratedE2ETest } from '../sandbox/executeE2E.js';
import { parseSpecMarkdown } from '../spec/load.js';
import { BARRIER_BYPASS_CONFIDENCE_CAP, importBarrierLint } from '../triage/importLint.js';
import { triage } from '../triage/mechanical.js';
import type { Finding } from '../triage/types.js';
import { readManifest } from './manifest.js';
import { buildObservations } from './observe.js';
import { assertSafeUnitName, atomicWriteFile, resolveInside } from './paths.js';
import type { GenerationRequestFile, JudgeResult, JudgeUnitResult } from './types.js';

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
 * Resolve the default confidence cap when `--confidence-cap` is not explicitly
 * provided. If `TESTBOTPRO_HARNESS` is set and non-empty, apply that harness's
 * capability cap; otherwise default to 1 so CI and standalone CLI runs stay
 * uncapped.
 */
function resolveDefaultConfidenceCap(): number {
  const harness = process.env.TESTBOTPRO_HARNESS?.trim();
  if (!harness) return 1;
  return getCapabilities(harness).confidenceCap;
}

/**
 * Deterministic, NO KEY. Execute the produced tests against the real
 * implementation in the two-process sandbox (N times for reproduction), run
 * mechanical triage, and emit findings as Markdown + JSON + SARIF into the work
 * dir. A failing, reproduced test is a candidate bug.
 */
export async function runJudge(opts: JudgeOptions): Promise<JudgeResult> {
  const reproduce = opts.reproduce ?? 3;
  if (!Number.isInteger(reproduce) || reproduce < 1) {
    throw new RangeError(`reproduce must be an integer >= 1, got ${reproduce}`);
  }
  if (
    opts.confidenceCap !== undefined &&
    (!Number.isFinite(opts.confidenceCap) || opts.confidenceCap < 0 || opts.confidenceCap > 1)
  ) {
    throw new RangeError(
      `confidenceCap must be a finite number between 0 and 1, got ${opts.confidenceCap}`,
    );
  }

  const manifest = await readManifest(opts.work);
  const baseCap = opts.confidenceCap ?? resolveDefaultConfidenceCap();
  const units: JudgeUnitResult[] = [];

  // Finding ids change across judge runs; stale classification state must not
  // be merged into fresh findings.
  await rm(join(opts.work, 'classify'), { recursive: true, force: true });
  await mkdir(join(opts.work, 'classify', 'requests'), { recursive: true });
  await mkdir(join(opts.work, 'classify', 'responses'), { recursive: true });

  for (const u of manifest.units) {
    assertSafeUnitName(u.unit);
    // The "subject" a finding locates to: the impl file (unit), app dir (e2e
    // http/browser), or CLI dir (e2e-cli).
    const subject = u.impl ?? u.app?.appDir ?? u.cli?.appDir ?? u.unit;
    const testPathAbs = resolveInside(opts.work, u.testPath);
    if (!existsSync(testPathAbs)) {
      units.push({ unit: u.unit, mode: u.mode, impl: subject, findings: [], testsPresent: false });
      continue;
    }
    const testCode = await readFile(testPathAbs, 'utf8');
    const specText = await readFile(u.spec, 'utf8');
    const isE2E = Boolean(u.app || u.cli);
    const adapter = isE2E ? undefined : getLanguageAdapter(u.language ?? DEFAULT_LANGUAGE_ID);

    let runs: TestRunResult[];
    if (u.app && u.mode === 'e2e-browser') {
      // The browser executor boots the app and drives Playwright; it owns its
      // own N-run loop and degrades to a non-result if no browser is installed.
      runs = await runGeneratedBrowserTest({ testCode, target: u.app, reproduce });
    } else if (u.app) {
      // The HTTP E2E executor owns its own N-run loop, booting the app once and
      // resetting state between reproduction runs.
      runs = await runGeneratedE2ETest({ testCode, target: u.app, reproduce });
    } else if (u.cli) {
      // The CLI executor aliases `@cli` to a helper that spawns the binary and
      // captures exit/output; it owns its own N-run loop.
      runs = await runGeneratedCLITest({ testCode, target: u.cli, reproduce });
    } else {
      runs = [];
      for (let i = 0; i < reproduce; i++) {
        runs.push(await adapter!.runUnitTest({ testCode, subjectPath: u.impl!, env: u.env }));
      }
    }
    const request = JSON.parse(
      await readFile(resolveInside(opts.work, u.requestPath), 'utf8'),
    ) as GenerationRequestFile;
    const projectRoot = findProjectRoot();
    const lintInput = {
      testCode,
      allowedSpecifier: request.importSpecifier || manifest.importSpecifier,
      subjectPath: u.impl ?? u.app?.appDir ?? u.cli?.appDir,
      subjectIsDir: !u.impl && Boolean(u.app?.appDir || u.cli?.appDir),
      cwd: projectRoot,
      testFileDir: join(projectRoot, '.tmp-testbotpro', 'run'),
    };
    const barrierViolations = adapter ? adapter.lintBarrier(lintInput) : importBarrierLint(lintInput);
    const hygieneNotes = adapter ? (adapter.lintTestHygiene?.(testCode) ?? []) : seedLint(testCode);
    const notes = [...hygieneNotes, ...barrierViolations.map((v) => v.message)];
    const effectiveCap =
      barrierViolations.length > 0
        ? Math.min(baseCap, BARRIER_BYPASS_CONFIDENCE_CAP)
        : baseCap;
    let findings: Finding[];
    if (runs.length > 0 && runs.every((r) => !r.ran)) {
      const firstError = runs.find((r) => r.error)?.error ?? 'test runner failed to execute';
      const sanitizedError = u.impl
        ? sanitizeFailureMessage(firstError, u.impl, projectRoot)
        : firstError;
      const classification = adapter?.classifyFailure?.(sanitizedError) ?? 'environment';
      findings = [
        {
          unit: u.unit,
          mode: u.mode,
          id: `${u.unit}.${u.mode}.0`,
          testName: '(test runner)',
          classification,
          failedRuns: runs.length,
          totalRuns: runs.length,
          failureMessage: sanitizedError,
          specFidelity: { assertedLiterals: [], unsupportedLiterals: [] },
          confidence: Math.min(0.3, effectiveCap),
          ...(notes.length > 0 ? { notes } : {}),
        },
      ];
    } else {
      findings = capFindingsConfidence(
        triage({
          unit: u.unit,
          observations: buildObservations(runs),
          testCode,
          specText,
          ...(adapter
            ? {
                extractBlocks: (code) => adapter.extractTestBlocks(code),
                classifyFailure: adapter.classifyFailure
                  ? (msg) => adapter.classifyFailure!(msg)
                  : () => undefined,
              }
            : {}),
        }),
        effectiveCap,
      ).map((f, i) => ({
        ...f,
        mode: u.mode,
        id: `${u.unit}.${u.mode}.${i}`,
        ...(notes.length > 0 ? { notes } : {}),
      }));
    }
    units.push({ unit: u.unit, mode: u.mode, impl: subject, findings, testsPresent: true });

    // Stage-2 handshake: one classification request per candidate bug, holding
    // only spec-side evidence — the implementation is never included. Skip
    // stage-2 for barrier-bypassed units so they cannot be promoted to
    // gate-blocking spec-violations.
    if (barrierViolations.length > 0) continue;
    const claims = parseSpecMarkdown(specText).claims;
    for (const f of findings) {
      if (f.classification !== 'candidate-bug') continue;
      const sanitizedFailure =
        f.failureMessage && u.impl
          ? sanitizeFailureMessage(f.failureMessage, u.impl, projectRoot)
          : f.failureMessage;
      const responsePath = join('classify', 'responses', `${f.id}.json`);
      resolveInside(opts.work, responsePath);
      const classifyRequest: ClassifyRequestFile = {
        findingId: f.id!,
        unit: u.unit,
        mode: u.mode,
        testName: f.testName,
        specText,
        claims,
        facade: request.facade,
        testCode,
        failureMessage: sanitizedFailure,
        reproduction: { failedRuns: f.failedRuns, totalRuns: f.totalRuns },
        specFidelity: f.specFidelity,
        responsePath,
      };
      const classifyRequestPath = resolveInside(
        join(opts.work, 'classify', 'requests'),
        `${f.id}.json`,
      );
      await writeFile(classifyRequestPath, JSON.stringify(classifyRequest, null, 2), 'utf8');
    }
  }

  const findings = units.flatMap((u) => u.findings);
  const markdown = renderFindingsMarkdown(findings);
  const serialized = JSON.stringify({ units }, null, 2);
  await writeFile(join(opts.work, 'findings.md'), markdown, 'utf8');
  await atomicWriteFile(join(opts.work, 'judge.json'), serialized);
  await atomicWriteFile(join(opts.work, 'findings.json'), serialized);
  await writeFile(
    join(opts.work, 'findings.sarif'),
    JSON.stringify(renderSarif(units), null, 2),
    'utf8',
  );

  console.log(markdown);
  return { units, findings };
}
