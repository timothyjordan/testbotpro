import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface CorpusItem {
  /** Directory name within the corpus. */
  name: string;
  /** Exported unit name (from meta.json). */
  unit: string;
  /** Ground-truth description of the injected bug. */
  bug: string;
  dir: string;
  correctPath: string;
  buggyPath: string;
  specPath: string;
  /** Frozen spec, authored from the CORRECT behavior, independent of either impl. */
  specText: string;
}

const CORPUS_ROOT = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'benchmark',
  'corpus',
);

/** Load all items in a named corpus (e.g. "ts-mini"), sorted by name. */
export function loadCorpus(name: string): CorpusItem[] {
  const root = join(CORPUS_ROOT, name);
  if (!existsSync(root)) {
    throw new Error(`corpus not found: ${name} (looked in ${root})`);
  }
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const dir = join(root, d.name);
      const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')) as {
        unit: string;
        bug: string;
      };
      return {
        name: d.name,
        unit: meta.unit,
        bug: meta.bug,
        dir,
        correctPath: join(dir, 'correct.ts'),
        buggyPath: join(dir, 'buggy.ts'),
        specPath: join(dir, 'spec.md'),
        specText: readFileSync(join(dir, 'spec.md'), 'utf8'),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
