import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bootApp } from '../e2e/appProcess.js';
import type { E2ETargetSpec } from '../e2e/contract.js';
import { findProjectRoot, type TestRunResult } from './execute.js';

export interface RunGeneratedBrowserTestOptions {
  /** The Playwright spec written by the adversary (uses @playwright/test + page). */
  testCode: string;
  target: E2ETargetSpec;
  reproduce?: number;
  baseDir?: string;
  keepArtifacts?: boolean;
}

async function loadPlaywrightTest(
  cwd: string = process.cwd(),
): Promise<typeof import('@playwright/test') | undefined> {
  try {
    return await import('@playwright/test');
  } catch {
    // Fall back to resolving @playwright/test from the user's workspace (cwd).
  }
  try {
    const cwdRequire = createRequire(join(cwd, 'package.json'));
    const resolved = cwdRequire.resolve('@playwright/test');
    return (await import(pathToFileURL(resolved).href)) as typeof import('@playwright/test');
  } catch {
    return undefined;
  }
}

/**
 * Locate the Playwright CLI binary, checking testbotpro's own projectRoot first
 * and falling back to the user's workspace (cwd) when installed there instead.
 */
export function resolvePlaywrightBin(
  projectRoot: string,
  cwd: string = process.cwd(),
): { bin: string; cwd: string } | undefined {
  const binName = process.platform === 'win32' ? 'playwright.cmd' : 'playwright';
  const ownBin = join(projectRoot, 'node_modules', '.bin', binName);
  if (existsSync(ownBin)) return { bin: ownBin, cwd: projectRoot };
  const cwdBin = join(cwd, 'node_modules', '.bin', binName);
  if (existsSync(cwdBin)) return { bin: cwdBin, cwd };
  return undefined;
}

/**
 * Is a Playwright browser actually installed? The browser path is OPTIONAL: when
 * the browser cannot be launched (common in headless CI without
 * `playwright install`), the run degrades to an environment non-result rather
 * than failing. Authorization invariants live in the HTTP path, so the
 * security-critical coverage never depends on this.
 */
export async function browserAvailable(cwd: string = process.cwd()): Promise<boolean> {
  try {
    const pw = await loadPlaywrightTest(cwd);
    if (!pw) return false;
    const path = pw.chromium.executablePath();
    return typeof path === 'string' && existsSync(path);
  } catch {
    return false;
  }
}

/**
 * Execute an adversary-generated Playwright spec against a RUNNING app. Same
 * boot/reset/teardown discipline as the HTTP executor, but drives a real
 * browser for UI-observable claims. Returns one TestRunResult per reproduction
 * run (the shape judge folds). When no browser is installed, returns N
 * environment non-results so the absence never manufactures a finding.
 */
export async function runGeneratedBrowserTest(
  opts: RunGeneratedBrowserTestOptions,
): Promise<TestRunResult[]> {
  const reproduce = opts.reproduce ?? 3;

  if (!(await browserAvailable())) {
    return Array.from({ length: reproduce }, () => ({
      ran: false,
      error: 'no Playwright browser installed (run `pnpm exec playwright install chromium`)',
      cases: [],
    }));
  }

  const projectRoot = findProjectRoot();
  const resolvedPw = resolvePlaywrightBin(projectRoot);
  if (!resolvedPw) {
    return Array.from({ length: reproduce }, () => ({
      ran: false,
      error: 'playwright CLI binary not found in project or workspace node_modules/.bin',
      cases: [],
    }));
  }

  // Place the ephemeral work dir under the root that owns Playwright so both
  // playwright.config.ts and generated.spec.ts resolve `@playwright/test` from
  // the same node_modules tree as the Playwright CLI binary.
  const baseDir = opts.baseDir ?? join(resolvedPw.cwd, '.tmp-testbotpro');
  const workDir = join(baseDir, randomUUID());
  await mkdir(workDir, { recursive: true });

  const boot = await bootApp({
    start: opts.target.start,
    appDir: opts.target.appDir,
    healthPath: opts.target.healthPath,
  });
  if (!boot.ok) {
    if (!opts.keepArtifacts) await rm(workDir, { recursive: true, force: true });
    return Array.from({ length: reproduce }, () => ({ ran: false, error: boot.error, cases: [] }));
  }

  try {
    const specPath = join(workDir, 'generated.spec.ts');
    const configPath = join(workDir, 'playwright.config.ts');
    const resultPath = join(workDir, 'pw-result.json');
    await writeFile(specPath, opts.testCode, 'utf8');
    await writeFile(
      configPath,
      `import { defineConfig } from '@playwright/test';\n` +
        `export default defineConfig({\n` +
        `  testDir: ${JSON.stringify(workDir)},\n` +
        `  testMatch: 'generated.spec.ts',\n` +
        // Keep all artifacts (traces, error-context) inside the throwaway work
        // dir so a failing spec never writes test-results/ into the user's repo.
        `  outputDir: ${JSON.stringify(join(workDir, 'pw-artifacts'))},\n` +
        // retries 0: the tool's own N-run reproduction is the single flake gate.
        `  retries: 0, fullyParallel: false, workers: 1,\n` +
        `  reporter: [['json', { outputFile: ${JSON.stringify(resultPath)} }]],\n` +
        `  use: { baseURL: ${JSON.stringify(boot.app.baseUrl)}, headless: true },\n` +
        `});\n`,
      'utf8',
    );

    const runs: TestRunResult[] = [];
    for (let i = 0; i < reproduce; i++) {
      await resetState(boot.app.baseUrl + opts.target.resetPath);
      runs.push(await runPlaywright(resolvedPw, configPath, resultPath));
    }
    return runs;
  } finally {
    await boot.app.stop();
    if (!opts.keepArtifacts) await rm(workDir, { recursive: true, force: true });
  }
}

async function runPlaywright(
  resolved: { bin: string; cwd: string },
  configPath: string,
  resultPath: string,
): Promise<TestRunResult> {
  await rm(resultPath, { force: true });
  const stderr = await spawnPlaywright(resolved.bin, ['test', '--config', configPath], resolved.cwd);
  if (!existsSync(resultPath)) {
    return { ran: false, error: stderr.trim() || 'playwright produced no result file', cases: [] };
  }
  const result = parsePlaywrightJson(await readFile(resultPath, 'utf8'));
  await rm(resultPath, { force: true });
  return result;
}

function spawnPlaywright(bin: string, args: string[], cwd: string): Promise<string> {
  const childEnv: NodeJS.ProcessEnv = { CI: 'true', NO_COLOR: '1' };
  for (const [k, v] of Object.entries(process.env)) {
    if (!k.startsWith('VITEST')) childEnv[k] = v;
  }
  return new Promise((resolve) => {
    const child = spawn(bin, args, { cwd, env: childEnv });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    child.stdout.on('data', () => {});
    child.on('close', () => resolve(stderr));
    child.on('error', (err) => resolve(String(err)));
  });
}

interface PwSuite {
  title?: string;
  specs?: Array<{
    title?: string;
    ok?: boolean;
    tests?: Array<{ results?: Array<{ error?: { message?: string }; errors?: Array<{ message?: string }> }> }>;
  }>;
  suites?: PwSuite[];
}

/** Parse Playwright's JSON reporter output into the shared TestRunResult shape. */
function parsePlaywrightJson(json: string): TestRunResult {
  let data: { suites?: PwSuite[] };
  try {
    data = JSON.parse(json) as { suites?: PwSuite[] };
  } catch {
    return { ran: false, error: 'could not parse playwright json output', cases: [] };
  }

  const cases: TestRunResult['cases'] = [];
  const walk = (suite: PwSuite, prefix: string[]): void => {
    // Skip the file-name suite title so case names read like the spec's titles.
    const here = suite.title && !suite.title.endsWith('.ts') ? [...prefix, suite.title] : prefix;
    for (const spec of suite.specs ?? []) {
      const name = [...here, spec.title].filter(Boolean).join(' ');
      const status = spec.ok ? 'passed' : 'failed';
      const result = spec.tests?.[0]?.results?.[0];
      const failureMessage =
        status === 'failed'
          ? (result?.error?.message ?? result?.errors?.map((e) => e.message).join('\n'))?.trim()
          : undefined;
      cases.push({ name, status, failureMessage });
    }
    for (const child of suite.suites ?? []) walk(child, here);
  };
  for (const s of data.suites ?? []) walk(s, []);

  if (cases.length === 0) return { ran: false, error: 'no playwright specs ran', cases: [] };
  return { ran: true, cases };
}

async function resetState(resetUrl: string): Promise<void> {
  try {
    await fetch(resetUrl, { method: 'POST' });
  } catch {
    // target without a reset endpoint runs against accumulated state
  }
}
