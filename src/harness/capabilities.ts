import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface HarnessCapabilities {
  /** Can the harness spawn a fresh subagent with isolated context? */
  cleanSubagent: boolean;
  /** Can the harness structurally hide the implementation from the test-writer? */
  fileDeny: boolean;
  /**
   * Confidence ceiling to apply to findings when generation happened WITHOUT a
   * structural barrier (the main-agent fallback). 1.0 means no cap.
   */
  confidenceCap: number;
  notes?: string;
}

const FILE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'harness',
  'common',
  'capabilities.json',
);

let cache: Record<string, HarnessCapabilities> | undefined;

function load(): Record<string, HarnessCapabilities> {
  cache ??= JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, HarnessCapabilities>;
  return cache;
}

/**
 * Capabilities for a harness id (env TESTBOTPRO_HARNESS by default). Falls back
 * to the conservative "unknown" profile so an unrecognized harness is treated as
 * advisory, never silently assumed safe.
 */
export function getCapabilities(harnessId?: string): HarnessCapabilities {
  const id = harnessId ?? process.env.TESTBOTPRO_HARNESS ?? 'unknown';
  const map = load();
  return map[id] ?? map.unknown!;
}

export function listHarnesses(): string[] {
  return Object.keys(load());
}

/** Cap each finding's confidence at `cap` (no-op when cap >= 1). */
export function capFindingsConfidence<T extends { confidence: number }>(
  findings: T[],
  cap: number,
): T[] {
  if (cap >= 1) return findings;
  return findings.map((f) => (f.confidence > cap ? { ...f, confidence: cap } : f));
}
