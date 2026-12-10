import { execFile } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';
import { FixtureGenerator } from '../src/generate/fixture.js';
import { runGenerate } from '../src/pipeline/generate.js';
import { runJudge } from '../src/pipeline/judge.js';
import { runPlan } from '../src/pipeline/plan.js';

const execFileAsync = promisify(execFile);
const BIN = fileURLToPath(new URL('../bin/testbotpro.mjs', import.meta.url));
const REPO = fileURLToPath(new URL('..', import.meta.url));

const corpus = (p: string) =>
  fileURLToPath(new URL(`../benchmark/corpus/ts-mini/${p}`, import.meta.url));

const WORK = join('.tmp-testbotpro', 'pipeline-test');

// An adversarial test that catches the clamp upper-bound bug (fails on buggy.ts).
const CLAMP_TEST = `
import { describe, it, expect } from 'vitest';
import { clamp } from '@subject';
describe('clamp', () => {
  it('returns max when above max', () => { expect(clamp(15, 0, 10)).toBe(10); });
  it('returns the value when in range', () => { expect(clamp(5, 0, 10)).toBe(5); });
});
`;

describe('pipeline plan -> generate -> judge (offline, no key)', () => {
  beforeAll(() => {
    if (existsSync(WORK)) rmSync(WORK, { recursive: true, force: true });
  });

  it('plans, fills tests from a fixture, judges, and emits SARIF', async () => {
    // plan (no key)
    const manifest = await runPlan({
      targets: [{ unit: 'clamp', impl: corpus('clamp/buggy.ts'), spec: corpus('clamp/spec.md') }],
      work: WORK,
    });
    expect(manifest.units).toHaveLength(1);

    // the generation request must carry the façade + spec but NOT the impl body
    const request = JSON.parse(
      await readFile(join(WORK, manifest.units[0]!.requestPath), 'utf8'),
    ) as { facade: string; specText: string };
    expect(request.facade).toMatch(/function clamp/);
    expect(request.facade).not.toMatch(/BUG/); // body comment stripped
    expect(request.facade).not.toMatch(/return value/); // body stripped
    expect(request.specText).toMatch(/inclusive range/);

    // generate via fixture (stands in for a subagent / provider; no key).
    // The prose preamble simulates a model that ignored "code only" — the
    // pipeline must strip it before writing the test file.
    await runGenerate(
      { work: WORK },
      new FixtureGenerator({
        'clamp:adversarial': `Note: here is the test file you asked for.\n${CLAMP_TEST}`,
      }),
    );
    expect(existsSync(join(WORK, 'tests', 'clamp.adversarial.test.ts'))).toBe(true);
    const written = await readFile(join(WORK, 'tests', 'clamp.adversarial.test.ts'), 'utf8');
    expect(written).not.toMatch(/Note:/);
    expect(written).toMatch(/^import /);

    // judge (no key) — runs against buggy impl, triages
    const result = await runJudge({ work: WORK, reproduce: 2 });
    const bugs = result.findings.filter((f) => f.classification === 'candidate-bug');
    expect(bugs.length).toBeGreaterThanOrEqual(1);
    expect(bugs[0]!.testName).toMatch(/above max/);

    // SARIF emitted and well-formed
    const sarif = JSON.parse(await readFile(join(WORK, 'findings.sarif'), 'utf8'));
    expect(sarif.version).toBe('2.1.0');
    const sarifResults = sarif.runs[0].results;
    expect(sarifResults.length).toBeGreaterThanOrEqual(1);
    expect(sarifResults[0].ruleId).toBe('spec-violation');
    expect(sarifResults[0].locations[0].physicalLocation.artifactLocation.uri).toMatch(/^file:/);

    // JSON findings emitted
    expect(existsSync(join(WORK, 'findings.json'))).toBe(true);
  }, 60_000);

  it('detects and demotes a generated test that bypasses @subject via an absolute path', async () => {
    const bypassWork = join('.tmp-testbotpro', 'pipeline-bypass-test');
    if (existsSync(bypassWork)) rmSync(bypassWork, { recursive: true, force: true });

    const implPath = corpus('clamp/buggy.ts');
    await runPlan({
      targets: [{ unit: 'clamp', impl: implPath, spec: corpus('clamp/spec.md') }],
      work: bypassWork,
    });

    const bypassTest = `
import { describe, it, expect } from 'vitest';
import { clamp } from ${JSON.stringify(implPath)};
describe('clamp', () => {
  it('returns max when above max', () => { expect(clamp(15, 0, 10)).toBe(10); });
});
`;
    await runGenerate(
      { work: bypassWork },
      new FixtureGenerator({ 'clamp:adversarial': bypassTest }),
    );

    const { DEFAULT_GATE_CONFIDENCE, shouldFail } = await import('../src/pipeline/gate.js');
    const result = await runJudge({ work: bypassWork, reproduce: 2 });
    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0]!;
    expect(finding.confidence).toBeLessThan(DEFAULT_GATE_CONFIDENCE);
    expect(shouldFail(result.findings, DEFAULT_GATE_CONFIDENCE)).toBe(false);
    expect(finding.notes?.some((n) => n.includes(implPath))).toBe(true);

    // Stage-2 classify request must not be emitted for a barrier-bypassed unit
    expect(existsSync(join(bypassWork, 'classify', 'requests', `${finding.id}.json`))).toBe(false);

    // Findings markdown surfaces the offending specifier to the user
    const md = await readFile(join(bypassWork, 'findings.md'), 'utf8');
    expect(md).toContain(implPath);
  }, 60_000);

  it('enforces TESTBOTPRO_HARNESS confidenceCap by default and lets explicit confidenceCap override it', async () => {
    const capWork = join('.tmp-testbotpro', 'pipeline-harness-cap-test');
    if (existsSync(capWork)) rmSync(capWork, { recursive: true, force: true });

    // Avoid unsupported numeric literals in the assertion so uncapped stage-1 confidence is 1.0.
    const cleanClampTest = `
import { describe, it, expect } from 'vitest';
import { clamp } from '@subject';
describe('clamp', () => {
  it('returns max when above max', () => {
    const max = 10;
    expect(clamp(15, 0, max)).toBe(max);
  });
});
`;
    await runPlan({
      targets: [{ unit: 'clamp', impl: corpus('clamp/buggy.ts'), spec: corpus('clamp/spec.md') }],
      work: capWork,
    });
    await runGenerate(
      { work: capWork },
      new FixtureGenerator({ 'clamp:adversarial': cleanClampTest }),
    );

    const prevHarness = process.env.TESTBOTPRO_HARNESS;
    try {
      delete process.env.TESTBOTPRO_HARNESS;
      const uncappedResult = await runJudge({ work: capWork, reproduce: 2 });
      expect(uncappedResult.findings).toHaveLength(1);
      expect(uncappedResult.findings[0]!.confidence).toBe(1);

      process.env.TESTBOTPRO_HARNESS = 'cursor';
      const cursorResult = await runJudge({ work: capWork, reproduce: 2 });
      expect(cursorResult.findings).toHaveLength(1);
      expect(cursorResult.findings[0]!.confidence).toBe(0.7);

      process.env.TESTBOTPRO_HARNESS = 'unknown-tool';
      const unknownResult = await runJudge({ work: capWork, reproduce: 2 });
      expect(unknownResult.findings).toHaveLength(1);
      expect(unknownResult.findings[0]!.confidence).toBe(0.6);

      // Explicit confidenceCap takes precedence over TESTBOTPRO_HARNESS.
      const overrideResult = await runJudge({
        work: capWork,
        reproduce: 2,
        confidenceCap: 0.9,
      });
      expect(overrideResult.findings).toHaveLength(1);
      expect(overrideResult.findings[0]!.confidence).toBe(0.9);
    } finally {
      if (prevHarness === undefined) delete process.env.TESTBOTPRO_HARNESS;
      else process.env.TESTBOTPRO_HARNESS = prevHarness;
    }
  }, 60_000);

  it('CLI run executes stage-2 classification and report even when --provider is omitted', async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'tbp-cli-run-'));
    const work = join(tmp, 'work');
    const providerScript = join(tmp, 'fake-provider.mjs');
    const cleanClampTest = `
import { describe, it, expect } from 'vitest';
import { clamp } from '@subject';
describe('clamp', () => {
  it('returns max when above max', () => {
    const max = 10;
    expect(clamp(15, 0, max)).toBe(max);
  });
});
`;
    await writeFile(
      providerScript,
      `
import { readFileSync } from 'node:fs';
const input = readFileSync(0, 'utf8');
if (input.includes('Return the verdict JSON now.')) {
  const idMatch = /findingId:\\s*(\\S+)/.exec(input);
  const claimMatch = /- \\[([^\\]]+)\\]/.exec(input);
  console.log(JSON.stringify({
    findingId: idMatch ? idMatch[1] : 'clamp.adversarial.0',
    classification: 'spec-violation',
    violatedClaimId: claimMatch ? claimMatch[1] : null,
    rationale: 'clamp failed to cap values above max',
    confidence: 0.95,
  }));
} else {
  console.log(${JSON.stringify(cleanClampTest)});
}
`,
      'utf8',
    );

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      TESTBOTPRO_PROVIDER: 'command',
      TESTBOTPRO_GEN_COMMAND: `${process.execPath} ${JSON.stringify(providerScript)}`,
    };
    delete env.TESTBOTPRO_HARNESS;

    try {
      let exitCode = 0;
      try {
        await execFileAsync(
          process.execPath,
          [
            BIN,
            'run',
            '--unit',
            'clamp',
            '--impl',
            corpus('clamp/buggy.ts'),
            '--spec',
            corpus('clamp/spec.md'),
            '--work',
            work,
            '--reproduce',
            '2',
          ],
          { cwd: REPO, env },
        );
      } catch (err) {
        exitCode = (err as { code?: number }).code ?? 1;
      }

      // Spec-violation at confidence 0.95 blocks the default gate (exit code 1).
      expect(exitCode).toBe(1);
      expect(existsSync(join(work, 'classify', 'responses', 'clamp.adversarial.0.json'))).toBe(true);
      const findingsJson = JSON.parse(await readFile(join(work, 'findings.json'), 'utf8')) as {
        units: Array<{
          findings: Array<{
            classification: string;
            classifier?: { status: string; classification?: string };
          }>;
        }>;
      };
      const finding = findingsJson.units[0]?.findings[0];
      expect(finding?.classification).toBe('spec-violation');
      expect(finding?.classifier?.status).toBe('ok');
      expect(finding?.classifier?.classification).toBe('spec-violation');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 60_000);
});
