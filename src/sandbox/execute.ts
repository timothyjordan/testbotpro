import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
  /** Base dir for ephemeral run dirs. Default: <cwd>/.tmp-testbotpro */
  baseDir?: string;
  /** Keep the work dir for debugging. Default: false. */
  keepArtifacts?: boolean;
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
 * function mounts it only at run time and returns pass/fail + assertion text —
 * never the source itself. This is the second half of the black-box barrier.
 */
export async function runGeneratedTest(opts: RunGeneratedTestOptions): Promise<TestRunResult> {
  const projectRoot = findProjectRoot();
  const baseDir = opts.baseDir ?? join(projectRoot, '.tmp-testbotpro');
  const workDir = join(baseDir, randomUUID());
  await mkdir(workDir, { recursive: true });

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

  const result = await runVitestConfig(workDir, configPath);

  if (!opts.keepArtifacts) await rm(workDir, { recursive: true, force: true });
  return sanitizeTestRunResult(result, subjectAbs, projectRoot);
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
  const relPatterns = relNeedles.map((n) => new RegExp(`(?<![\\w./\\\\@-])${escapeRegExp(n)}`, 'g'));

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
 * specifiers — `@subject` vs `@target` — but run vitest identically). The
 * result file is removed after parsing so a reused work dir never reads a stale
 * result on the next reproduction run.
 */
export async function runVitestConfig(workDir: string, configPath: string): Promise<TestRunResult> {
  const projectRoot = findProjectRoot();
  const vitestBin = join(projectRoot, 'node_modules', '.bin', 'vitest');
  const resultPath = join(workDir, 'result.json');
  await rm(resultPath, { force: true });
  const { stderr } = await spawnVitest(
    vitestBin,
    ['run', '--root', workDir, '--config', configPath, '--reporter=json', '--outputFile', resultPath],
    projectRoot,
  );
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
): Promise<{ code: number; stderr: string }> {
  // Strip inherited VITEST_* vars so a parent vitest run can't confuse the child
  // (this runner is also exercised from within the tool's own vitest suite).
  const childEnv: NodeJS.ProcessEnv = { CI: 'true', NO_COLOR: '1' };
  for (const [k, v] of Object.entries(process.env)) {
    if (!k.startsWith('VITEST')) childEnv[k] = v;
  }

  return new Promise((resolvePromise) => {
    const child = spawn(bin, args, { cwd, env: childEnv });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    child.stdout.on('data', () => {});
    child.on('close', (code) => resolvePromise({ code: code ?? 0, stderr }));
    child.on('error', (err) => resolvePromise({ code: 1, stderr: String(err) }));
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
