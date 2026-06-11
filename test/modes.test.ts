import { existsSync, rmSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { FixtureGenerator } from '../src/generate/fixture.js';
import { runGenerate } from '../src/pipeline/generate.js';
import { runJudge } from '../src/pipeline/judge.js';
import { runPlan } from '../src/pipeline/plan.js';

const corpus = (p: string) =>
  fileURLToPath(new URL(`../benchmark/corpus/ts-mini/${p}`, import.meta.url));

const WORK = join('.tmp-testbotpro', 'modes-test');
const TARGETS = [
  { unit: 'clamp', impl: corpus('clamp/buggy.ts'), spec: corpus('clamp/spec.md') },
];

// Example-based adversarial test that catches the clamp upper-bound bug.
const ADVERSARIAL_TEST = `
import { describe, it, expect } from 'vitest';
import { clamp } from '@subject';
describe('clamp', () => {
  it('returns max when above max', () => { expect(clamp(15, 0, 10)).toBe(10); });
});
`;

// A REAL seeded fast-check property encoding the spec's range invariant; the
// buggy impl returns values above max, so this must fail deterministically.
const PROPERTY_TEST = `
import { describe, it } from 'vitest';
import * as fc from 'fast-check';
import { clamp } from '@subject';
describe('clamp properties', () => {
  it('result always lies within [min, max]', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -100, max: 100 }),
        fc.integer({ min: -50, max: 50 }),
        fc.integer({ min: -50, max: 50 }),
        (v, a, b) => {
          const min = Math.min(a, b);
          const max = Math.max(a, b);
          const r = clamp(v, min, max);
          return r >= min && r <= max;
        },
      ),
      { seed: 42, numRuns: 50 },
    );
  });
});
`;

// Same property WITHOUT a seed — must trigger the determinism lint note.
const UNSEEDED_PROPERTY_TEST = PROPERTY_TEST.replace('{ seed: 42, numRuns: 50 }', '{ numRuns: 50 }');

describe('multi-mode work dirs (adversarial + property)', () => {
  beforeAll(() => {
    if (existsSync(WORK)) rmSync(WORK, { recursive: true, force: true });
  });

  it('plans one request per (unit, mode) with mode-tagged file names', async () => {
    const manifest = await runPlan({
      targets: TARGETS,
      work: WORK,
      modes: ['adversarial', 'property'],
    });
    expect(manifest.version).toBe(2);
    expect(manifest.units).toHaveLength(2);
    expect(manifest.units.map((u) => u.mode).sort()).toEqual(['adversarial', 'property']);
    expect(manifest.units[0]!.requestPath).toBe(join('requests', 'clamp.adversarial.json'));
    expect(manifest.units[1]!.testPath).toBe(join('tests', 'clamp.property.test.ts'));

    const propertyRequest = JSON.parse(
      await readFile(join(WORK, 'requests', 'clamp.property.json'), 'utf8'),
    ) as { mode: string; facade: string; specText: string };
    expect(propertyRequest.mode).toBe('property');
    expect(propertyRequest.facade).toMatch(/function clamp/);
    expect(propertyRequest.specText).toMatch(/inclusive range/);
  });

  it('rejects the baseline mode (plan never ships implementation source)', async () => {
    await expect(
      runPlan({ targets: TARGETS, work: join(WORK, 'reject'), modes: ['baseline'] }),
    ).rejects.toThrow(/cannot be planned/);
  });

  it('fills both modes from a fixture and judges them with mode-tagged findings', async () => {
    await runGenerate(
      { work: WORK },
      new FixtureGenerator({
        'clamp:adversarial': ADVERSARIAL_TEST,
        'clamp:property': PROPERTY_TEST,
      }),
    );
    expect(existsSync(join(WORK, 'tests', 'clamp.adversarial.test.ts'))).toBe(true);
    expect(existsSync(join(WORK, 'tests', 'clamp.property.test.ts'))).toBe(true);

    const result = await runJudge({ work: WORK, reproduce: 2 });
    expect(result.units).toHaveLength(2);

    const adversarial = result.findings.filter((f) => f.mode === 'adversarial');
    const property = result.findings.filter((f) => f.mode === 'property');
    expect(adversarial.length).toBeGreaterThanOrEqual(1);
    expect(property.length).toBeGreaterThanOrEqual(1);

    // The seeded property must fail REPRODUCIBLY (same seed, same counterexample).
    expect(property[0]!.classification).toBe('candidate-bug');
    expect(property[0]!.id).toBe('clamp.property.0');
    expect(property[0]!.failureMessage).toMatch(/seed/i);
    // A correctly seeded test carries no determinism note.
    expect(property[0]!.notes ?? []).toHaveLength(0);
  }, 120_000);

  it('flags an unseeded fc.assert with a determinism note', async () => {
    const work = join(WORK, 'unseeded');
    await runPlan({ targets: TARGETS, work, modes: ['property'] });
    await writeFile(join(work, 'tests', 'clamp.property.test.ts'), UNSEEDED_PROPERTY_TEST, 'utf8');

    const result = await runJudge({ work, reproduce: 2 });
    expect(result.findings.length).toBeGreaterThanOrEqual(1);
    expect(result.findings[0]!.notes?.join(' ')).toMatch(/seed/);
  }, 120_000);
});
