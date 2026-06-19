import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { CLITargetSpec } from '../src/e2e/cliContract.js';
import { runGeneratedCLITest } from '../src/sandbox/executeCLI.js';

const cliDir = fileURLToPath(new URL('./fixtures/cli', import.meta.url));

function target(variant: 'correct' | 'buggy'): CLITargetSpec {
  return {
    bin: ['node', `${variant}.mjs`],
    appDir: cliDir,
    contract: {
      summary: 'Greets a name passed via --name; a missing --name is rejected with a non-zero exit.',
    },
  };
}

// The exit-code invariant: a valid invocation greets and exits 0; a missing
// required --name must be rejected with a non-zero exit. This is the test an
// adversary would write from the spec, hand-authored here to exercise the
// executor independently of the model (mirrors e2e-execute.test.ts).
const GREET_TEST = `
import { describe, it, expect } from 'vitest';
import { cli } from '@cli';

describe('greet cli', () => {
  it('greets the given name and exits 0', async () => {
    const { code, stdout } = await cli.run(['--name', 'Ada']);
    expect(code).toBe(0);
    expect(stdout).toMatch(/Hello, Ada/);
  });

  it('rejects a missing required --name with a non-zero exit', async () => {
    const { code } = await cli.run([]);
    expect(code).not.toBe(0);
  });
});
`;

function statusesFor(runs: Awaited<ReturnType<typeof runGeneratedCLITest>>, name: RegExp) {
  return runs.map((r) => r.cases.find((c) => name.test(c.name))?.status);
}

describe('runGeneratedCLITest (@cli inject, spawn, capture)', () => {
  it('the spec test PASSES against the correct CLI, reproducibly', async () => {
    const runs = await runGeneratedCLITest({
      testCode: GREET_TEST,
      target: target('correct'),
      reproduce: 2,
    });
    expect(runs).toHaveLength(2);
    expect(runs.every((r) => r.ran)).toBe(true);
    expect(runs.every((r) => r.cases.every((c) => c.status === 'passed'))).toBe(true);
  }, 60_000);

  it('the SAME test FAILS reproducibly against the buggy CLI (missing-name not rejected)', async () => {
    const runs = await runGeneratedCLITest({
      testCode: GREET_TEST,
      target: target('buggy'),
      reproduce: 2,
    });
    expect(runs.every((r) => r.ran)).toBe(true);
    // The exit-code case fails every run (the bug is deterministic)...
    expect(statusesFor(runs, /rejects a missing/)).toEqual(['failed', 'failed']);
    // ...while the positive greet case still passes.
    expect(statusesFor(runs, /greets the given/)).toEqual(['passed', 'passed']);
  }, 60_000);
});
