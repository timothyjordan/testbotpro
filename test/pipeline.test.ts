import { existsSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { FixtureGenerator } from '../src/generate/fixture.js';
import { runGenerate } from '../src/pipeline/generate.js';
import { runJudge } from '../src/pipeline/judge.js';
import { runPlan } from '../src/pipeline/plan.js';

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
});
