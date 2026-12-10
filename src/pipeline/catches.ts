import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { GenerationMode } from '../generate/types.js';
import type { Classification, Finding } from '../triage/types.js';
import { DEFAULT_GATE_CONFIDENCE, blockingFindings } from './gate.js';
import { atomicWriteFile } from './paths.js';

export const CATCHES_JSON_FILE = 'catches.json';
export const CATCHES_MARKDOWN_FILE = 'catches.md';

const catchEntrySchema = z.object({
  key: z.string(),
  unit: z.string(),
  mode: z
    .enum(['adversarial', 'property', 'e2e-http', 'e2e-browser', 'e2e-cli', 'baseline'])
    .optional(),
  testName: z.string(),
  classification: z.enum([
    'candidate-bug',
    'spec-violation',
    'spec-ambiguity',
    'environment',
    'flaky',
    'test-wrong',
    'passed',
  ]),
  confidence: z.number(),
  violatedClaimId: z.string().nullable().optional(),
  rationale: z.string().optional(),
  recordedAt: z.string(),
});

const catchLogSchema = z.object({
  catches: z.array(catchEntrySchema),
});

/**
 * One gate-worthy finding, recorded the first time it clears the bar. This is
 * the running record of bugs testbotpro's spec-only pass caught: by
 * construction, none of these ever ran in the project's own hand-written test
 * suite, so the log is the evidence for "caught what your regular tests
 * missed" instead of a one-run claim that gets overwritten on the next judge.
 */
export interface CatchEntry {
  /** Dedup key: unit + mode + testName. Stable across judge/report re-runs. */
  key: string;
  unit: string;
  mode?: GenerationMode;
  testName: string;
  classification: Classification;
  confidence: number;
  violatedClaimId?: string | null;
  rationale?: string;
  recordedAt: string;
}

export interface CatchLog {
  catches: CatchEntry[];
}

function catchKey(f: Finding): string {
  return `${f.unit}::${f.mode ?? ''}::${f.testName}`;
}

export async function readCatchLog(work: string): Promise<CatchLog> {
  const path = join(work, CATCHES_JSON_FILE);
  if (!existsSync(path)) return { catches: [] };
  const raw = await readFile(path, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `invalid JSON in ${path}: ${err instanceof Error ? err.message : String(err)}`,
      { cause: err },
    );
  }
  const result = catchLogSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `invalid catch log in ${path}: ${result.error.issues.map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`).join('; ')}`,
    );
  }
  return result.data;
}

export interface RecordCatchesOptions {
  /** Confidence bar a finding must clear to be logged. Default: the CI gate default. */
  gateConfidence?: number;
  now?: () => string;
}

/**
 * Append newly gate-worthy findings (reproduced candidate bugs or classified
 * spec-violations, at/above the confidence bar) to the persistent catch log in
 * the work dir. Findings already keyed in the log are left untouched, so
 * calling this after both `judge` and `report` on the same run never
 * double-counts. Returns only the entries newly appended this call.
 */
export async function recordCatches(
  work: string,
  findings: Finding[],
  opts: RecordCatchesOptions = {},
): Promise<CatchEntry[]> {
  const log = await readCatchLog(work);
  const seen = new Set(log.catches.map((c) => c.key));
  const now = opts.now ?? (() => new Date().toISOString());

  const fresh: CatchEntry[] = [];
  for (const f of blockingFindings(findings, opts.gateConfidence ?? DEFAULT_GATE_CONFIDENCE)) {
    const key = catchKey(f);
    if (seen.has(key)) continue;
    seen.add(key);
    fresh.push({
      key,
      unit: f.unit,
      mode: f.mode,
      testName: f.testName,
      classification: f.classification,
      confidence: f.confidence,
      violatedClaimId: f.classifier?.status === 'ok' ? f.classifier.violatedClaimId : undefined,
      rationale: f.classifier?.status === 'ok' ? f.classifier.rationale : undefined,
      recordedAt: now(),
    });
  }

  if (fresh.length > 0) {
    log.catches.push(...fresh);
    await mkdir(work, { recursive: true });
    await atomicWriteFile(join(work, CATCHES_JSON_FILE), JSON.stringify(log, null, 2));
    await writeFile(join(work, CATCHES_MARKDOWN_FILE), renderCatchLogMarkdown(log.catches), 'utf8');
  }
  return fresh;
}

/** Render the full accumulated catch log as Markdown. */
export function renderCatchLogMarkdown(catches: CatchEntry[]): string {
  const lines: string[] = ['# testbotpro catch log', ''];
  if (catches.length === 0) {
    lines.push('_No catches recorded yet._', '');
    return lines.join('\n');
  }
  lines.push(
    `**${catches.length}** bug${catches.length === 1 ? '' : 's'} caught that never ran in the ` +
      "project's own test suite.",
    '',
  );
  for (const c of [...catches].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))) {
    lines.push(`## ${c.unit}${c.mode ? ` [${c.mode}]` : ''} — ${c.testName}`);
    lines.push(
      `- **${c.classification}** · confidence ${c.confidence.toFixed(2)} · recorded ${c.recordedAt}`,
    );
    if (c.violatedClaimId) lines.push(`- violates claim \`${c.violatedClaimId}\``);
    if (c.rationale) lines.push(`- ${c.rationale}`);
    lines.push('');
  }
  return lines.join('\n');
}
