import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type AppHandle, bootApp } from '../e2e/appProcess.js';
import type { E2ETargetSpec } from '../e2e/contract.js';
import { resetState, resolveSameOriginUrl } from '../e2e/url.js';
import { findProjectRoot, type TestRunResult } from './execute.js';
import {
  buildSandboxEnv,
  exitCodeFromClose,
  resolveRunTimeoutMs,
  resolveSandboxBaseDir,
  signalChild,
  trackChildProcess,
  untrackChildProcess,
} from './processUtils.js';

export interface RunGeneratedBrowserTestOptions {
  /** The Playwright spec written by the adversary (uses @playwright/test + page). */
  testCode: string;
  target: E2ETargetSpec;
  reproduce?: number;
  baseDir?: string;
  keepArtifacts?: boolean;
  /** Max time per Playwright reproduction run in ms. Default: 300_000 (or TESTBOTPRO_RUN_TIMEOUT_MS). */
  timeoutMs?: number;
}

/**
 * Is a Playwright browser actually installed? The browser path is OPTIONAL: when
 * the browser cannot be launched (common in headless CI without
 * `playwright install`), the run degrades to an environment non-result rather
 * than failing. Authorization invariants live in the HTTP path, so the
 * security-critical coverage never depends on this.
 */
export async function browserAvailable(): Promise<boolean> {
  try {
    const { chromium } = await import('@playwright/test');
    const path = chromium.executablePath();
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
  const baseDir = await resolveSandboxBaseDir(opts.baseDir, projectRoot);
  const workDir = join(baseDir, randomUUID());
  await mkdir(workDir, { recursive: true });

  let app: AppHandle | undefined;
  try {
    const boot = await bootApp({
      start: opts.target.start,
      appDir: opts.target.appDir,
      healthPath: opts.target.healthPath,
      env: opts.target.env,
    });
    if (!boot.ok) {
      return Array.from({ length: reproduce }, () => ({
        ran: false,
        error: boot.error,
        cases: [],
      }));
    }
    app = boot.app;

    let resetUrl: string;
    try {
      resetUrl = resolveSameOriginUrl(app.baseUrl, opts.target.resetPath);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return Array.from({ length: reproduce }, () => ({
        ran: false,
        error: message,
        cases: [],
      }));
    }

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
        `  use: { baseURL: ${JSON.stringify(app.baseUrl)}, headless: true },\n` +
        `});\n`,
      'utf8',
    );

    const runs: TestRunResult[] = [];
    for (let i = 0; i < reproduce; i++) {
      const reset = await resetState(resetUrl);
      if (!reset.ok) {
        runs.push({ ran: false, error: reset.error, cases: [] });
        continue;
      }
      runs.push(await runPlaywright(projectRoot, configPath, resultPath, opts.timeoutMs));
    }
    return runs;
  } finally {
    if (app) await app.stop();
    if (!opts.keepArtifacts) await rm(workDir, { recursive: true, force: true });
  }
}

async function runPlaywright(
  projectRoot: string,
  configPath: string,
  resultPath: string,
  timeoutMs?: number,
): Promise<TestRunResult> {
  const effectiveTimeoutMs = resolveRunTimeoutMs(timeoutMs);
  await rm(resultPath, { force: true });
  const bin = join(projectRoot, 'node_modules', '.bin', 'playwright');
  const { stderr, timedOut } = await spawnPlaywright(
    bin,
    ['test', '--config', configPath],
    projectRoot,
    effectiveTimeoutMs,
  );
  if (timedOut) {
    await rm(resultPath, { force: true });
    return { ran: false, error: `playwright timed out after ${effectiveTimeoutMs}ms`, cases: [] };
  }
  if (!existsSync(resultPath)) {
    return { ran: false, error: stderr.trim() || 'playwright produced no result file', cases: [] };
  }
  const result = parsePlaywrightJson(await readFile(resultPath, 'utf8'));
  await rm(resultPath, { force: true });
  return result;
}

function spawnPlaywright(
  bin: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
): Promise<{ code: number; stderr: string; timedOut: boolean }> {
  const childEnv = buildSandboxEnv();
  const detached = process.platform !== 'win32';
  return new Promise((resolve) => {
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
      resolve(result);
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
      if (timedOut) {
        finishTimeout();
        return;
      }
      finish({ code: exitCodeFromClose(code, signal), stderr, timedOut: false });
    });
    child.on('error', (err) => finish({ code: 1, stderr: String(err), timedOut }));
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
