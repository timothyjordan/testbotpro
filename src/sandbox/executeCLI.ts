import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CLITargetSpec } from '../e2e/cliContract.js';
import { CLI_SPECIFIER, renderCliHelper } from '../e2e/cliHelper.js';
import { findProjectRoot, runVitestConfig, type TestRunResult } from './execute.js';
import { resolveSandboxBaseDir } from './processUtils.js';

export interface RunGeneratedCLITestOptions {
  /** The test source written by the adversary. Imports the CLI from '@cli'. */
  testCode: string;
  /** The CLI target to drive. */
  target: CLITargetSpec;
  /** Reproduction runs. Each `cli.run()` already uses a fresh temp cwd. Default 3. */
  reproduce?: number;
  baseDir?: string;
  keepArtifacts?: boolean;
  /** Max time per Vitest reproduction run in ms. Default: 300_000 (or TESTBOTPRO_RUN_TIMEOUT_MS). */
  timeoutMs?: number;
}

/**
 * Execute an adversary-generated test against a published CLI. The right half of
 * the black-box barrier for e2e-cli: alias `@cli` to a generated helper that
 * spawns the resolved binary and captures exit code + output, run the test N
 * times, and return pass/fail. The generator only ever saw the spec + CLI
 * contract; this function mounts the binary at run time and never exposes its
 * source. Returns one TestRunResult per reproduction run, the same shape `judge`
 * folds via buildObservations.
 */
export async function runGeneratedCLITest(
  opts: RunGeneratedCLITestOptions,
): Promise<TestRunResult[]> {
  const reproduce = opts.reproduce ?? 3;
  const projectRoot = findProjectRoot();
  const baseDir = await resolveSandboxBaseDir(opts.baseDir, projectRoot);
  const workDir = join(baseDir, randomUUID());
  await mkdir(workDir, { recursive: true });
  // Keep CLI temp cwds outside any host project tree (git repo, package.json,
  // etc.) so CLI behavior is never affected by ancestor config files, while
  // still removing the entire root in finally.
  const cliTempRoot = await mkdtemp(join(tmpdir(), 'tbp-cli-root-'));

  try {
    const helperPath = join(workDir, 'cli.helper.ts');
    const configPath = join(workDir, 'vitest.config.ts');
    await writeFile(helperPath, renderCliHelper(opts.target, { tempRoot: cliTempRoot }), 'utf8');
    await writeFile(join(workDir, 'generated.test.ts'), opts.testCode, 'utf8');
    await writeFile(
      configPath,
      `import { defineConfig } from 'vitest/config';\n` +
        `export default defineConfig({\n` +
        `  resolve: { alias: { ${JSON.stringify(CLI_SPECIFIER)}: ${JSON.stringify(helperPath)} } },\n` +
        `  test: { root: ${JSON.stringify(workDir)}, include: ['generated.test.ts'], testTimeout: 35_000 },\n` +
        `});\n`,
      'utf8',
    );

    const runs: TestRunResult[] = [];
    for (let i = 0; i < reproduce; i++) {
      runs.push(await runVitestConfig(workDir, configPath, opts.timeoutMs));
    }
    return runs;
  } finally {
    await rm(cliTempRoot, { recursive: true, force: true });
    if (!opts.keepArtifacts) await rm(workDir, { recursive: true, force: true });
  }
}
