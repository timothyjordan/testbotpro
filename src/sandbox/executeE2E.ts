import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { bootApp } from '../e2e/appProcess.js';
import type { E2ETargetSpec } from '../e2e/contract.js';
import { TARGET_SPECIFIER, renderTargetHelper } from '../e2e/targetHelper.js';
import { findProjectRoot, runVitestConfig, type TestRunResult } from './execute.js';

export interface RunGeneratedE2ETestOptions {
  /** The test source written by the adversary. Imports the app from '@target'. */
  testCode: string;
  /** The running-app target to boot and test against. */
  target: E2ETargetSpec;
  /** Reproduction runs (state is reset between each). Default 3. */
  reproduce?: number;
  baseDir?: string;
  keepArtifacts?: boolean;
}

/**
 * Execute an adversary-generated E2E test against a RUNNING app. The right half
 * of the black-box barrier for E2E: boot the app on an ephemeral port, alias
 * `@target` to a generated HTTP-client helper bound to the live URL, run the
 * test N times resetting app state between runs, and tear the app down. The
 * generator only ever saw the spec + contract; this function mounts the running
 * app at run time and returns pass/fail — never app source.
 *
 * Returns one TestRunResult per reproduction run, the same shape `judge`
 * already folds via buildObservations. A boot/health failure yields N
 * file-level non-results (no cases -> no findings), so a flaky environment can
 * never manufacture a false bug.
 */
export async function runGeneratedE2ETest(
  opts: RunGeneratedE2ETestOptions,
): Promise<TestRunResult[]> {
  const reproduce = opts.reproduce ?? 3;
  const projectRoot = findProjectRoot();
  const baseDir = opts.baseDir ?? join(projectRoot, '.tmp-testbotpro');
  const workDir = join(baseDir, randomUUID());
  await mkdir(workDir, { recursive: true });

  const boot = await bootApp({
    start: opts.target.start,
    appDir: opts.target.appDir,
    healthPath: opts.target.healthPath,
  });
  if (!boot.ok) {
    if (!opts.keepArtifacts) await rm(workDir, { recursive: true, force: true });
    return Array.from({ length: reproduce }, () => ({
      ran: false,
      error: boot.error,
      cases: [],
    }));
  }

  try {
    const helperPath = join(workDir, 'target.helper.ts');
    const configPath = join(workDir, 'vitest.config.ts');
    await writeFile(helperPath, renderTargetHelper(boot.app.baseUrl, opts.target), 'utf8');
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
      await resetState(boot.app.baseUrl + opts.target.resetPath);
      runs.push(await runVitestConfig(workDir, configPath));
    }
    return runs;
  } finally {
    await boot.app.stop();
    if (!opts.keepArtifacts) await rm(workDir, { recursive: true, force: true });
  }
}

/** Re-seed app state before a reproduction run so each run starts identical. */
async function resetState(resetUrl: string): Promise<void> {
  try {
    await fetch(resetUrl, { method: 'POST' });
  } catch {
    // A target without a reset endpoint just runs against accumulated state;
    // the reference app always has one.
  }
}
