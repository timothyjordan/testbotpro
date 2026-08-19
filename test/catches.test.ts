import { existsSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  CATCHES_JSON_FILE,
  CATCHES_MARKDOWN_FILE,
  readCatchLog,
  recordCatches,
  renderCatchLogMarkdown,
} from '../src/pipeline/catches.js';
import type { Classification, Finding } from '../src/triage/types.js';

const WORK = join('.tmp-testbotpro', 'catches-test');

function finding(
  over: Partial<Finding> & { classification: Classification; confidence: number },
): Finding {
  return {
    unit: 'clamp',
    mode: 'adversarial',
    testName: 'never exceeds max',
    failedRuns: 3,
    totalRuns: 3,
    specFidelity: { assertedLiterals: [], unsupportedLiterals: [] },
    ...over,
  };
}

describe('recordCatches', () => {
  beforeEach(() => {
    if (existsSync(WORK)) rmSync(WORK, { recursive: true, force: true });
  });

  it('reading a log before anything is recorded returns an empty log', async () => {
    await expect(readCatchLog(WORK)).resolves.toEqual({ catches: [] });
  });

  it('records a gate-worthy candidate bug and persists catches.json + catches.md', async () => {
    const f = finding({ classification: 'candidate-bug', confidence: 1 });
    const fresh = await recordCatches(WORK, [f]);

    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toMatchObject({
      unit: 'clamp',
      mode: 'adversarial',
      testName: 'never exceeds max',
      classification: 'candidate-bug',
      confidence: 1,
    });
    expect(typeof fresh[0]!.recordedAt).toBe('string');

    expect(existsSync(join(WORK, CATCHES_JSON_FILE))).toBe(true);
    const log = await readCatchLog(WORK);
    expect(log.catches).toHaveLength(1);

    const md = await readFile(join(WORK, CATCHES_MARKDOWN_FILE), 'utf8');
    expect(md).toMatch(/clamp/);
    expect(md).toMatch(/never exceeds max/);
  });

  it('does not record findings below the confidence bar or non-bug classifications', async () => {
    const low = finding({ classification: 'candidate-bug', confidence: 0.5 });
    const ambiguity = finding({ classification: 'spec-ambiguity', confidence: 1 });
    const flaky = finding({ classification: 'flaky', confidence: 1 });

    const fresh = await recordCatches(WORK, [low, ambiguity, flaky]);
    expect(fresh).toHaveLength(0);
    expect(existsSync(join(WORK, CATCHES_JSON_FILE))).toBe(false);
  });

  it('does not duplicate a catch already keyed in the log on a re-run', async () => {
    const f = finding({ classification: 'candidate-bug', confidence: 1 });
    await recordCatches(WORK, [f]);
    const second = await recordCatches(WORK, [f]);

    expect(second).toHaveLength(0);
    const log = await readCatchLog(WORK);
    expect(log.catches).toHaveLength(1);
  });

  it('records a classified spec-violation with its claim + rationale', async () => {
    const f = finding({
      classification: 'spec-violation',
      confidence: 0.9,
      classifier: {
        status: 'ok',
        classification: 'spec-violation',
        violatedClaimId: 'claim-1',
        rationale: 'the upper bound is never enforced',
        confidence: 0.9,
      },
    });
    const fresh = await recordCatches(WORK, [f]);
    expect(fresh[0]).toMatchObject({
      classification: 'spec-violation',
      violatedClaimId: 'claim-1',
      rationale: 'the upper bound is never enforced',
    });
  });

  it('treats a different unit/mode/testName as a distinct catch even if other fields match', async () => {
    const a = finding({ classification: 'candidate-bug', confidence: 1, testName: 'a' });
    const b = finding({ classification: 'candidate-bug', confidence: 1, testName: 'b' });
    await recordCatches(WORK, [a]);
    const fresh = await recordCatches(WORK, [a, b]);

    expect(fresh).toHaveLength(1);
    expect(fresh[0]!.testName).toBe('b');
    const log = await readCatchLog(WORK);
    expect(log.catches).toHaveLength(2);
  });

  it('honors a custom gate confidence and clock', async () => {
    const f = finding({ classification: 'candidate-bug', confidence: 0.6 });
    const fresh = await recordCatches(WORK, [f], {
      gateConfidence: 0.5,
      now: () => '2026-01-01T00:00:00.000Z',
    });
    expect(fresh).toHaveLength(1);
    expect(fresh[0]!.recordedAt).toBe('2026-01-01T00:00:00.000Z');
  });
});

describe('renderCatchLogMarkdown', () => {
  it('renders an empty-state message when there are no catches', () => {
    expect(renderCatchLogMarkdown([])).toMatch(/No catches recorded yet/);
  });

  it('renders each catch with its classification, confidence, and claim', () => {
    const md = renderCatchLogMarkdown([
      {
        key: 'clamp::adversarial::never exceeds max',
        unit: 'clamp',
        mode: 'adversarial',
        testName: 'never exceeds max',
        classification: 'spec-violation',
        confidence: 0.9,
        violatedClaimId: 'claim-1',
        rationale: 'the upper bound is never enforced',
        recordedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    expect(md).toMatch(/clamp \[adversarial\]/);
    expect(md).toMatch(/never exceeds max/);
    expect(md).toMatch(/spec-violation/);
    expect(md).toMatch(/claim-1/);
    expect(md).toMatch(/the upper bound is never enforced/);
  });
});
