import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type AppHandle, bootApp } from '../e2e/appProcess.js';
import type { E2ETargetSpec } from '../e2e/contract.js';
import { TARGET_SPECIFIER, renderTargetHelper } from '../e2e/targetHelper.js';
import { resetState, resolveSameOriginUrl } from '../e2e/url.js';
import { findProjectRoot, runVitestConfig, type TestRunResult } from './execute.js';
import { resolveSandboxBaseDir } from './processUtils.js';

export interface RunGeneratedE2ETestOptions {
  /** The test source written by the adversary. Imports the app from '@target'. */
  testCode: string;
  /** The running-app target to boot and test against. */
  target: E2ETargetSpec;
  /** Reproduction runs (state is reset between each). Default 3. */
  reproduce?: number;
  baseDir?: string;
  keepArtifacts?: boolean;
  /** Max time per Vitest reproduction run in ms. Default: 300_000 (or TESTBOTPRO_RUN_TIMEOUT_MS). */
  timeoutMs?: number;
}

/**
 * Execute an adversary-generated E2E test against a RUNNING app. The right half
 * of the black-box barrier for E2E: boot the app on an ephemeral port, alias
 * `@target` to a generated HTTP-client helper bound to the live URL, run the
 * test N times resetting app state between runs, and tear the app down. The
 * generator only ever saw the spec + contract; this function mounts the running
 * app at run time and returns pass/fail, never app source.
 *
 * Returns one TestRunResult per reproduction run, the same shape `judge`
 * already folds via buildObservations. A boot/health/reset failure yields
 * file-level non-results (no cases -> no findings), so a flaky environment can
 * never manufacture a false bug.
 */
export async function runGeneratedE2ETest(
  opts: RunGeneratedE2ETestOptions,
): Promise<TestRunResult[]> {
  const reproduce = opts.reproduce ?? 3;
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

    const helperPath = join(workDir, 'target.helper.ts');
    const configPath = join(workDir, 'vitest.config.ts');
    await writeFile(helperPath, renderTargetHelper(app.baseUrl, opts.target), 'utf8');
    await writeFile(join(workDir, 'generated.test.ts'), opts.testCode, 'utf8');
    await writeFile(
      configPath,
      `import { defineConfig } from 'vitest/config';\n` +
        `export default defineConfig({\n` +
        `  resolve: { alias: { ${JSON.stringify(TARGET_SPECIFIER)}: ${JSON.stringify(helperPath)} } },\n` +
        `  test: { root: ${JSON.stringify(workDir)}, include: ['generated.test.ts'] },\n` +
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
      runs.push(await runVitestConfig(workDir, configPath, opts.timeoutMs));
    }
    return runs;
  } finally {
    if (app) await app.stop();
    if (!opts.keepArtifacts) await rm(workDir, { recursive: true, force: true });
  }
}
