import { existsSync, rmSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ClassifyRequestFile } from '../src/classify/types.js';
import { FixtureGenerator } from '../src/generate/fixture.js';
import { blockingFindings } from '../src/pipeline/gate.js';
import { listClassifyRequests } from '../src/pipeline/classify.js';
import { runGenerate } from '../src/pipeline/generate.js';
import { runJudge } from '../src/pipeline/judge.js';
import { runPlan } from '../src/pipeline/plan.js';
import { runReport } from '../src/pipeline/report.js';

const corpus = (p: string) =>
  fileURLToPath(new URL(`../benchmark/corpus/ts-mini/${p}`, import.meta.url));

const WORK = join('.tmp-testbotpro', 'report-test');

// Three tests that all fail on the buggy clamp (upper bound never enforced).
// Assertions avoid bare literals (identifiers / comparison matchers) so the
// spec-fidelity lint stays clean and composition math is exact.
const TESTS = `
import { describe, it, expect } from 'vitest';
import { clamp } from '@subject';
describe('clamp', () => {
  it('never returns a value greater than max', () => {
    const max = 10;
    expect(clamp(15, 0, max)).toBeLessThanOrEqual(max);
  });
  it('returns max when the value is above max', () => {
    const max = 10;
    expect(clamp(99, 0, max)).toBe(max);
  });
  it('caps far-above values to max', () => {
    const max = 10;
    expect(clamp(1000, 0, max)).toBeLessThanOrEqual(max);
  });
});
`;

describe('classify handshake + report (offline, no key)', () => {
  let requests: ClassifyRequestFile[] = [];

  beforeAll(async () => {
    if (existsSync(WORK)) rmSync(WORK, { recursive: true, force: true });
    await runPlan({
      targets: [{ unit: 'clamp', impl: corpus('clamp/buggy.ts'), spec: corpus('clamp/spec.md') }],
      work: WORK,
    });
    await runGenerate({ work: WORK }, new FixtureGenerator({ 'clamp:adversarial': TESTS }));
    await runJudge({ work: WORK, reproduce: 2 });

    const files = (await readdir(join(WORK, 'classify', 'requests'))).sort();
    requests = await Promise.all(
      files.map(async (f) =>
        JSON.parse(await readFile(join(WORK, 'classify', 'requests', f), 'utf8')),
      ),
    );
  }, 120_000);

  it('judge emits one impl-free classification request per candidate bug', async () => {
    expect(requests).toHaveLength(3);
    const req = requests[0]!;
    expect(req.findingId).toBe('clamp.adversarial.0');
    expect(req.claims.length).toBeGreaterThanOrEqual(4);
    expect(req.claims.some((c) => c.kind === 'negative')).toBe(true);
    expect(req.facade).toMatch(/declare function clamp/);
    // The barrier: no implementation bodies in anything the classifier sees.
    expect(req.facade).not.toMatch(/BUG/);
    expect(JSON.stringify(req)).not.toMatch(/upper bound is never enforced/);

    const listed = await listClassifyRequests(WORK);
    expect(listed).toHaveLength(3);
    expect(listed[0]!.requestPath).toMatch(/clamp\.adversarial\.0\.json$/);
  });

  it('report merges verdicts: gate blocks only the confirmed spec-violation', async () => {
    const [first, second, third] = requests as [
      ClassifyRequestFile,
      ClassifyRequestFile,
      ClassifyRequestFile,
    ];
    const negativeClaim = first.claims.find((c) => c.kind === 'negative')!;

    // Agent-path responses: bare verdict JSON written to responsePath.
    await writeFile(
      join(WORK, first.responsePath),
      JSON.stringify({
        findingId: first.findingId,
        classification: 'spec-violation',
        violatedClaimId: negativeClaim.id,
        rationale: 'The test encodes the never-exceed-max claim; the diff shows it violated.',
        confidence: 0.85,
      }),
      'utf8',
    );
    await writeFile(
      join(WORK, second.responsePath),
      JSON.stringify({
        findingId: second.findingId,
        classification: 'spec-ambiguity',
        violatedClaimId: negativeClaim.id,
        rationale: 'Arguably under-specified for this reading.',
        confidence: 0.9,
      }),
      'utf8',
    );
    // A model that produced garbage: report must cap, never gate.
    await writeFile(join(WORK, third.responsePath), 'sorry, I cannot produce JSON today', 'utf8');

    const result = await runReport({ work: WORK });
    const byId = new Map(result.findings.map((f) => [f.id, f]));

    const violation = byId.get(first.findingId)!;
    expect(violation.classification).toBe('spec-violation');
    expect(violation.confidence).toBe(0.85); // 1 × 1 × 0.85 × w(authority 2)=1
    expect(violation.classifier?.violatedClaimId).toBe(negativeClaim.id);

    const ambiguity = byId.get(second.findingId)!;
    expect(ambiguity.classification).toBe('spec-ambiguity');
    expect(ambiguity.confidence).toBeLessThanOrEqual(0.5);

    const invalid = byId.get(third.findingId)!;
    expect(invalid.classification).toBe('candidate-bug'); // mechanical stands
    expect(invalid.confidence).toBe(0.75); // capped below the gate
    expect(invalid.classifier?.status).toBe('invalid');

    const blocking = blockingFindings(result.findings);
    expect(blocking).toHaveLength(1);
    expect(blocking[0]!.id).toBe(first.findingId);

    // Rewritten artifacts reflect the classification.
    const md = await readFile(join(WORK, 'findings.md'), 'utf8');
    expect(md).toMatch(/spec-violation/);
    expect(md).toMatch(/Specification ambiguities/);
    expect(md).toMatch(/never-exceed-max claim/);

    const sarif = JSON.parse(await readFile(join(WORK, 'findings.sarif'), 'utf8'));
    const sarifResults = sarif.runs[0].results as Array<{
      properties: { classification: string; violatedClaimId?: string };
    }>;
    // spec-violation + the invalid-capped candidate-bug appear; ambiguity does not.
    expect(sarifResults).toHaveLength(2);
    expect(sarifResults.some((r) => r.properties.classification === 'spec-violation')).toBe(true);

    // Only the confirmed spec-violation is tracked as a catch: the ambiguity
    // never blocked, and the garbage-classifier finding was capped below the
    // gate, so neither pollutes the persistent log.
    const { readCatchLog } = await import('../src/pipeline/catches.js');
    const catchLog = await readCatchLog(WORK);
    expect(catchLog.catches).toHaveLength(1);
    expect(catchLog.catches[0]!.testName).toBe(violation.testName);
    expect(catchLog.catches[0]!.classification).toBe('spec-violation');
    expect(existsSync(join(WORK, 'catches.md'))).toBe(true);
  }, 60_000);

  it('skipping classification entirely leaves mechanical findings untouched', async () => {
    const work = join(WORK, 'no-classify');
    await runPlan({
      targets: [{ unit: 'clamp', impl: corpus('clamp/buggy.ts'), spec: corpus('clamp/spec.md') }],
      work,
    });
    await runGenerate({ work }, new FixtureGenerator({ 'clamp:adversarial': TESTS }));
    await runJudge({ work, reproduce: 2 });

    const result = await runReport({ work });
    for (const f of result.findings) {
      expect(f.classification).toBe('candidate-bug');
      expect(f.classifier).toBeUndefined();
      expect(f.confidence).toBe(1); // clean fidelity, full reproduction, no cap
    }

    // Mechanical candidate bugs at full confidence already clear the gate, so
    // they land in the catch log even without ever being classified.
    const { readCatchLog } = await import('../src/pipeline/catches.js');
    const catchLog = await readCatchLog(work);
    expect(catchLog.catches).toHaveLength(result.findings.length);
  }, 120_000);
});
