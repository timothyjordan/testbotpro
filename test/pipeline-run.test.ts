import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { FixtureClassifier } from '../src/classify/fixture.js';
import { FixtureGenerator } from '../src/generate/fixture.js';
import { runPipeline } from '../src/pipeline/run.js';

const corpus = (p: string) =>
  fileURLToPath(new URL(`../benchmark/corpus/ts-mini/${p}`, import.meta.url));

const CLAMP_TEST = `
import { describe, it, expect } from 'vitest';
import { clamp } from '@subject';
describe('clamp', () => {
  it('returns max when above max', () => { expect(clamp(15, 0, 10)).toBe(10); });
  it('returns the value when in range', () => { expect(clamp(5, 0, 10)).toBe(5); });
});
`;

const WORK_DIRS: string[] = [];

function workDir(name: string): string {
  const dir = join('.tmp-testbotpro', name);
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  WORK_DIRS.push(dir);
  return dir;
}

afterEach(() => {
  while (WORK_DIRS.length > 0) {
    rmSync(WORK_DIRS.pop()!, { recursive: true, force: true });
  }
});

describe('runPipeline (src/pipeline/run.ts)', () => {
  it('runs plan -> generate -> judge when no classifier is provided', async () => {
    const work = workDir('pipeline-run-no-classifier');
    const result = await runPipeline(
      {
        targets: [{ unit: 'clamp', impl: corpus('clamp/buggy.ts'), spec: corpus('clamp/spec.md') }],
        work,
        reproduce: 2,
      },
      new FixtureGenerator({ 'clamp:adversarial': CLAMP_TEST }),
    );

    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0]!;
    expect(finding.classification).toBe('candidate-bug');
    expect(finding.classifier).toBeUndefined();
    expect(existsSync(join(work, 'findings.json'))).toBe(true);
    expect(existsSync(join(work, 'findings.sarif'))).toBe(true);
  }, 60_000);

  it('runs plan -> generate -> judge -> classify -> report when a classifier is provided', async () => {
    const work = workDir('pipeline-run-with-classifier');
    const classifier = new FixtureClassifier({
      'clamp.adversarial.0': JSON.stringify({
        findingId: 'clamp.adversarial.0',
        classification: 'spec-violation',
        violatedClaimId: 'clamp-3',
        rationale: 'Buggy clamp fails to cap values above max.',
        confidence: 0.95,
      }),
    });

    const result = await runPipeline(
      {
        targets: [{ unit: 'clamp', impl: corpus('clamp/buggy.ts'), spec: corpus('clamp/spec.md') }],
        work,
        reproduce: 2,
      },
      new FixtureGenerator({ 'clamp:adversarial': CLAMP_TEST }),
      classifier,
    );

    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0]!;
    expect(finding.classification).toBe('spec-violation');
    expect(finding.classifier?.status).toBe('ok');
    expect(finding.classifier?.violatedClaimId).toBe('clamp-3');
    expect(existsSync(join(work, 'classify', 'responses', 'clamp.adversarial.0.json'))).toBe(true);
  }, 60_000);
});
