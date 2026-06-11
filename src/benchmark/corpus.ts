import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { E2ETargetSpec } from '../e2e/contract.js';

interface CorpusItemBase {
  /** Directory name within the corpus. */
  name: string;
  /** Subject name (from meta.json). */
  unit: string;
  /** Ground-truth description of the injected bug. */
  bug: string;
  dir: string;
  specPath: string;
  /** Frozen spec, authored from the CORRECT behavior, independent of either variant. */
  specText: string;
}

/** A unit corpus item: two implementation files. */
export interface UnitCorpusItem extends CorpusItemBase {
  kind: 'unit';
  correctPath: string;
  buggyPath: string;
}

/** An e2e corpus item: two app variants booted as running targets. */
export interface E2ECorpusItem extends CorpusItemBase {
  kind: 'e2e-http';
  buggyApp: E2ETargetSpec;
  correctApp: E2ETargetSpec;
}

export type CorpusItem = UnitCorpusItem | E2ECorpusItem;

export function isE2EItem(item: CorpusItem): item is E2ECorpusItem {
  return item.kind === 'e2e-http';
}

const BENCHMARK_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'benchmark');
const CORPUS_ROOT = join(BENCHMARK_ROOT, 'corpus');

interface RawMeta {
  unit: string;
  bug: string;
  kind?: 'unit' | 'e2e-http';
  app?: {
    buggyDir: string;
    correctDir: string;
    start: string[];
    healthPath: string;
    resetPath: string;
    users: E2ETargetSpec['users'];
    contract: E2ETargetSpec['contract'];
  };
}

/** Load all items in a named corpus (e.g. "ts-mini", "e2e-mini"), sorted by name. */
export function loadCorpus(name: string): CorpusItem[] {
  const root = join(CORPUS_ROOT, name);
  if (!existsSync(root)) {
    throw new Error(`corpus not found: ${name} (looked in ${root})`);
  }
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => loadItem(join(root, d.name), d.name))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function loadItem(dir: string, name: string): CorpusItem {
  const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')) as RawMeta;
  const base: CorpusItemBase = {
    name,
    unit: meta.unit,
    bug: meta.bug,
    dir,
    specPath: join(dir, 'spec.md'),
    specText: readFileSync(join(dir, 'spec.md'), 'utf8'),
  };

  if (meta.kind === 'e2e-http') {
    if (!meta.app) throw new Error(`e2e corpus item ${name} has no "app" in meta.json`);
    const app = meta.app;
    const toTarget = (appDir: string): E2ETargetSpec => ({
      start: app.start,
      appDir: resolve(BENCHMARK_ROOT, appDir),
      healthPath: app.healthPath,
      resetPath: app.resetPath,
      users: app.users,
      contract: app.contract,
    });
    return {
      ...base,
      kind: 'e2e-http',
      buggyApp: toTarget(app.buggyDir),
      correctApp: toTarget(app.correctDir),
    };
  }

  return {
    ...base,
    kind: 'unit',
    correctPath: join(dir, 'correct.ts'),
    buggyPath: join(dir, 'buggy.ts'),
  };
}
