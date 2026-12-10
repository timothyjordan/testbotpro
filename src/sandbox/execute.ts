import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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

    return await runVitestConfig(workDir, configPath, opts.timeoutMs);
  } finally {
    if (!opts.keepArtifacts) await rm(workDir, { recursive: true, force: true });
  }
}

/**
 * Run vitest once against a prepared work dir + config and parse the result.
 * Shared by the unit sandbox and the E2E executor (which alias different
 * specifiers, `@subject` vs `@target`, but run vitest identically). The
 * result file is removed after parsing so a reused work dir never reads a stale
 * result on the next reproduction run.
 */
export async function runVitestConfig(
  workDir: string,
  configPath: string,
  timeoutMs?: number,
): Promise<TestRunResult> {
  const effectiveTimeoutMs = resolveRunTimeoutMs(timeoutMs);
  const projectRoot = findProjectRoot();
  const vitestBin = join(projectRoot, 'node_modules', '.bin', 'vitest');
  const resultPath = join(workDir, 'result.json');
  await rm(resultPath, { force: true });
  const { stderr, timedOut } = await spawnVitest(
    vitestBin,
    ['run', '--root', workDir, '--config', configPath, '--reporter=json', '--outputFile', resultPath],
    projectRoot,
    effectiveTimeoutMs,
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

function spawnVitest(
  bin: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
): Promise<{ code: number; stderr: string; timedOut: boolean }> {
  const childEnv = buildSandboxEnv();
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

    const timeoutTimer = setTimeout(() => {
      timedOut = true;
      signalChild(child, 'SIGTERM', detached);
      killTimer = setTimeout(() => {
        signalChild(child, 'SIGKILL', detached);
      }, Math.min(2_000, Math.max(100, timeoutMs)));
    }, timeoutMs);

    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    child.stdout.resume();
    child.on('close', (code, signal) => {
      // Reap any lingering grandchildren left in the detached Vitest process group.
      if (detached) signalChild(child, 'SIGKILL', true);
      finish({ code: timedOut ? 124 : exitCodeFromClose(code, signal), stderr, timedOut });
    });
    child.on('error', (err) => finish({ code: 1, stderr: String(err), timedOut }));
  });
}

/** Parse vitest's Jest-style JSON reporter output into a flat result. */
function parseVitestJson(json: string): TestRunResult {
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
      };
      cases.push({
        name: a.fullName || a.title || 'unnamed test',
        status: a.status === 'passed' ? 'passed' : 'failed',
        failureMessage:
          a.status === 'passed' ? undefined : (a.failureMessages ?? []).join('\n').trim() || undefined,
      });
    }
  }

  if (cases.length === 0 && fileError) {
    return { ran: false, error: fileError, cases: [] };
  }
  return { ran: true, cases };
}
