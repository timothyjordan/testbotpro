import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  buildSandboxEnv,
  exitCodeFromClose,
  resolveRunTimeoutMs,
  resolveSandboxBaseDir,
  signalChild,
  trackChildProcess,
  untrackChildProcess,
} from './processUtils.js';

/** The import specifier the test-writer uses to reach the unit under test. */
export const SUBJECT_SPECIFIER = '@subject';

export interface TestCaseResult {
  name: string;
  status: 'passed' | 'failed';
  /** Assertion / error text when failed. Never contains implementation source. */
  failureMessage?: string;
}

export interface TestRunResult {
  /** True if the test file loaded and ran (even if some cases failed). */
  ran: boolean;
  /** File-level error (import failure, syntax error, alias miss) when !ran. */
  error?: string;
  cases: TestCaseResult[];
}

export interface RunGeneratedTestOptions {
  /** The test source written by the adversary. Imports the unit from '@subject'. */
  testCode: string;
  /** Absolute path to the REAL implementation to test against. */
  subjectPath: string;
  /** Base dir for ephemeral run dirs. Default: <projectRoot>/.tmp-testbotpro (or tmpdir fallback). */
  baseDir?: string;
  /** Keep the work dir for debugging. Default: false. */
  keepArtifacts?: boolean;
  /** Max time to wait for Vitest to finish in ms. Default: 300_000 (or TESTBOTPRO_RUN_TIMEOUT_MS). */
  timeoutMs?: number;
  /** Optional explicit environment variables merged on top of the sandbox allowlist. */
  env?: Record<string, string>;
}

/** Locate the project root (nearest ancestor with node_modules) from this file. */
export function findProjectRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    if (existsSync(join(dir, 'node_modules', '.bin'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

/**
 * Execute an adversary-generated test file against the real implementation in a
 * SEPARATE process. The generator never sees the implementation source; this
 * function mounts it only at run time and returns pass/fail + assertion text,
 * never the source itself. This is the second half of the black-box barrier.
 */
export async function runGeneratedTest(opts: RunGeneratedTestOptions): Promise<TestRunResult> {
  const projectRoot = findProjectRoot();
  const baseDir = await resolveSandboxBaseDir(opts.baseDir, projectRoot);
  const workDir = join(baseDir, randomUUID());
  await mkdir(workDir, { recursive: true });

  try {
    const subjectAbs = resolve(opts.subjectPath);
    const testPath = join(workDir, 'generated.test.ts');
    const configPath = join(workDir, 'vitest.config.ts');

    await writeFile(testPath, opts.testCode, 'utf8');
    await writeFile(
      configPath,
      `import { defineConfig } from 'vitest/config';\n` +
        `export default defineConfig({\n` +
        `  resolve: { alias: { ${JSON.stringify(SUBJECT_SPECIFIER)}: ${JSON.stringify(subjectAbs)} } },\n` +
        `  test: { root: ${JSON.stringify(workDir)}, include: ['generated.test.ts'] },\n` +
        `});\n`,
      'utf8',
    );

    const result = await runVitestConfig(workDir, configPath, opts.timeoutMs, opts.env);
    return sanitizeTestRunResult(result, subjectAbs, projectRoot);
  } finally {
    if (!opts.keepArtifacts) await rm(workDir, { recursive: true, force: true });
  }
}

const STACK_FRAME_RE = /^\s*(?:at\s+|❯\s*)/;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strip stack frames and paths referencing the implementation file so neither
 * runner output nor stage-2 classification requests leak the subject's path or
 * internal stack frames while keeping assertion messages intact.
 */
export function sanitizeFailureMessage(
  message: string,
  subjectPath: string,
  rootDir: string = findProjectRoot(),
): string {
  const subjectAbs = resolve(subjectPath);
  const subjectSlash = subjectAbs.replace(/\\/g, '/');
  const subjectUrl = pathToFileURL(subjectAbs).href;
  const relFromRoot = relative(rootDir, subjectAbs).replace(/\\/g, '/');
  const relFromCwd = relative(process.cwd(), subjectAbs).replace(/\\/g, '/');

  const absNeedles = [...new Set([subjectUrl, subjectAbs, subjectSlash])]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const relNeedles = [...new Set([relFromRoot, relFromCwd])]
    .filter((p) => Boolean(p) && !p.startsWith('..'))
    .sort((a, b) => b.length - a.length);
  const relPatterns = relNeedles.map(
    (n) => new RegExp(`(?<![\\w./\\\\@-])${escapeRegExp(n)}`, 'g'),
  );

  const sanitizedLines: string[] = [];
  for (const line of message.split('\n')) {
    const referencesAbs = absNeedles.some((n) => line.includes(n));
    const referencesRel = relPatterns.some((re) => {
      re.lastIndex = 0;
      return re.test(line);
    });
    const referencesSubject = referencesAbs || referencesRel;
    if (referencesSubject && STACK_FRAME_RE.test(line)) {
      // Preserve a non-assertion-library frame marker so isMatcherCrash does not
      // misclassify a crash inside the subject (e.g. a throwing getter under toEqual)
      // as a matcher crash in chai/@vitest.
      sanitizedLines.push(`    at ${SUBJECT_SPECIFIER}`);
      continue;
    }
    let next = line;
    if (referencesAbs) {
      for (const n of absNeedles) {
        next = next.split(n).join(SUBJECT_SPECIFIER);
      }
    }
    if (referencesRel) {
      for (const re of relPatterns) {
        re.lastIndex = 0;
        next = next.replace(re, SUBJECT_SPECIFIER);
      }
    }
    sanitizedLines.push(next);
  }
  return sanitizedLines.join('\n').trim();
}

function sanitizeTestRunResult(
  result: TestRunResult,
  subjectAbs: string,
  projectRoot: string,
): TestRunResult {
  return {
    ...result,
    ...(result.error ? { error: sanitizeFailureMessage(result.error, subjectAbs, projectRoot) } : {}),
    cases: result.cases.map((c) =>
      c.failureMessage
        ? { ...c, failureMessage: sanitizeFailureMessage(c.failureMessage, subjectAbs, projectRoot) }
        : c,
    ),
  };
}

/**
 * Run vitest once against a prepared work dir + config and parse the result.
 * Shared by the unit sandbox and the E2E executor (which alias different
 * specifiers, `@subject` vs `@target`, but run vitest identically). Uses a
 * tiny inline reporter so suite-level hook errors (such as a throwing
 * `beforeAll`) are distinguished per-suite from deliberate `it.skip`/`it.todo`.
 * The result file is removed after parsing so a reused work dir never reads a
 * stale result on the next reproduction run.
 */
export async function runVitestConfig(
  workDir: string,
  configPath: string,
  timeoutMs?: number,
  env?: Record<string, string>,
): Promise<TestRunResult> {
  const effectiveTimeoutMs = resolveRunTimeoutMs(timeoutMs);
  const projectRoot = findProjectRoot();
  const vitestBin = join(projectRoot, 'node_modules', '.bin', 'vitest');
  const resultPath = join(workDir, 'result.json');
  const reporterPath = join(workDir, 'tbp-reporter.mjs');
  await rm(resultPath, { force: true });
  await writeFile(reporterPath, buildVitestReporterSource(resultPath), 'utf8');
  const { stderr, timedOut } = await spawnVitest(
    vitestBin,
    ['run', '--root', workDir, '--config', configPath, '--reporter', reporterPath],
    projectRoot,
    effectiveTimeoutMs,
    env,
  );
  if (timedOut) {
    await rm(resultPath, { force: true });
    return { ran: false, error: `vitest timed out after ${effectiveTimeoutMs}ms`, cases: [] };
  }
  if (!existsSync(resultPath)) {
    return { ran: false, error: stderr.trim() || 'vitest produced no result file', cases: [] };
  }
  const result = parseVitestJson(await readFile(resultPath, 'utf8'));
  await rm(resultPath, { force: true });
  return result;
}

/**
 * Build a minimal Vitest 4 reporter that emits Jest-compatible JSON plus a
 * per-assertion `suiteError` field when a runnable test was skipped due to an
 * ancestor suite hook failure (e.g. `beforeAll` throwing). Deliberate
 * `it.skip` and `it.todo` tests do not receive `suiteError`.
 */
function buildVitestReporterSource(resultPath: string): string {
  return `import { writeFileSync } from 'node:fs';
const fmt = (errs) => (errs || []).map((e) => e?.stack || e?.message || String(e)).join('\\n').trim();
export default class TestbotproReporter {
  onTestRunEnd(testModules) {
    const testResults = [];
    for (const mod of testModules ?? []) {
      const modErr = fmt(typeof mod.errors === 'function' ? mod.errors() : []);
      const assertionResults = [];
      const walk = (node, ancestors, suiteError) => {
        const nodeErr = fmt(typeof node.errors === 'function' ? node.errors() : []);
        const inheritedErr = nodeErr || suiteError || undefined;
        if (node.type === 'test') {
          const res = node.result();
          const mode = node.options?.mode;
          const fullName = [...ancestors, node.name].join(' ');
          const failureMessages = (res.errors || []).map((e) => e?.stack || e?.message || String(e));
          const status = mode === 'todo' ? 'todo' : res.state;
          assertionResults.push({
            title: node.name,
            fullName,
            status,
            failureMessages,
            ...(status === 'skipped' && mode !== 'skip' && mode !== 'todo' && inheritedErr
              ? { suiteError: inheritedErr }
              : {}),
          });
          return;
        }
        const nextAncestors = node.type === 'suite' ? [...ancestors, node.name] : ancestors;
        for (const child of node.children ?? []) walk(child, nextAncestors, inheritedErr);
      };
      walk(mod, [], modErr || undefined);
      const failed = Boolean(modErr) || assertionResults.some((a) => a.status === 'failed' || a.suiteError);
      testResults.push({
        status: failed ? 'failed' : 'passed',
        message: modErr,
        assertionResults,
      });
    }
    writeFileSync(${JSON.stringify(resultPath)}, JSON.stringify({ testResults }), 'utf8');
  }
}
`;
}

function spawnVitest(
  bin: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
  extraEnv?: Record<string, string>,
): Promise<{ code: number; stderr: string; timedOut: boolean }> {
  const childEnv = buildSandboxEnv(extraEnv);
  const detached = process.platform !== 'win32';

  return new Promise((resolvePromise) => {
    const child = spawn(bin, args, { cwd, env: childEnv, detached });
    trackChildProcess(child, detached);
    let stderr = '';
    let settled = false;
    let timedOut = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = (result: { code: number; stderr: string; timedOut: boolean }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutTimer);
      if (killTimer !== undefined) clearTimeout(killTimer);
      untrackChildProcess(child);
      resolvePromise(result);
    };

    const finishTimeout = () => {
      child.stdout?.destroy();
      child.stderr?.destroy();
      finish({ code: 124, stderr, timedOut: true });
    };

    const timeoutTimer = setTimeout(() => {
      timedOut = true;
      signalChild(child, 'SIGTERM', detached);
      killTimer = setTimeout(() => {
        signalChild(child, 'SIGKILL', detached);
        finishTimeout();
      }, Math.min(2_000, Math.max(100, timeoutMs)));
    }, timeoutMs);

    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    child.stdout.resume();
    child.on('exit', () => {
      if (timedOut) finishTimeout();
    });
    child.on('close', (code, signal) => {
      // Reap any lingering grandchildren left in the detached Vitest process group.
      if (detached) signalChild(child, 'SIGKILL', true);
      if (timedOut) {
        finishTimeout();
        return;
      }
      finish({ code: exitCodeFromClose(code, signal), stderr, timedOut: false });
    });
    child.on('error', (err) => finish({ code: 1, stderr: String(err), timedOut }));
  });
}

/** Parse vitest's Jest-style JSON reporter output into a flat result. */
export function parseVitestJson(json: string): TestRunResult {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { ran: false, error: 'could not parse vitest json output', cases: [] };
  }

  const fileResults = (data as { testResults?: unknown[] }).testResults ?? [];
  const cases: TestCaseResult[] = [];
  let fileError: string | undefined;

  for (const fileRaw of fileResults) {
    const file = fileRaw as {
      status?: string;
      message?: string;
      assertionResults?: unknown[];
    };
    const assertions = file.assertionResults ?? [];
    if (assertions.length === 0 && file.status === 'failed' && file.message) {
      // The test file failed to load/compile (e.g. wrong API, ADVERSARY_HIDDEN).
      fileError = file.message;
      continue;
    }
    for (const aRaw of assertions) {
      const a = aRaw as {
        title?: string;
        fullName?: string;
        status?: string;
        failureMessages?: string[];
        suiteError?: string;
      };
      if (a.status === 'passed' || a.status === 'failed') {
        cases.push({
          name: a.fullName || a.title || 'unnamed test',
          status: a.status,
          failureMessage:
            a.status === 'passed'
              ? undefined
              : (a.failureMessages ?? []).join('\n').trim() || undefined,
        });
      } else if (a.suiteError) {
        // A runnable test was skipped because an ancestor suite hook threw.
        cases.push({
          name: a.fullName || a.title || 'unnamed test',
          status: 'failed',
          failureMessage: a.suiteError.trim() || undefined,
        });
      }
      // Deliberate skipped, pending, todo, or disabled assertions without a
      // suiteError are ignored so they never false-block triage.
    }
  }

  if (cases.length === 0 && fileError) {
    return { ran: false, error: fileError, cases: [] };
  }
  return { ran: true, cases };
}
