import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { SUBJECT_SPECIFIER } from '../sandbox/execute.js';
import { generateFacade } from '../sandbox/facade.js';
import { parseSpecMarkdown } from '../spec/load.js';
import { writeManifest } from './manifest.js';
import { MANIFEST_VERSION, type GenerationRequestFile, type Manifest, type TargetInput, type UnitEntry } from './types.js';

export interface PlanOptions {
  targets: TargetInput[];
  work: string;
}

/**
 * Deterministic, NO KEY. For each target, build the spec + façade and write a
 * per-unit generation request (spec + façade only, never the implementation) plus
 * a manifest into the work dir. Whoever fills the tests next (a clean subagent on
 * the host agent's billing, or a provider) only ever sees these requests.
 */
export async function runPlan(opts: PlanOptions): Promise<Manifest> {
  await mkdir(join(opts.work, 'requests'), { recursive: true });
  await mkdir(join(opts.work, 'tests'), { recursive: true });

  const units: UnitEntry[] = [];
  for (const t of opts.targets) {
    const impl = resolve(t.impl);
    const spec = resolve(t.spec);
    const specText = await readFile(spec, 'utf8');
    parseSpecMarkdown(specText); // validate the spec up front
    const facade = generateFacade(impl);

    const requestPath = join('requests', `${t.unit}.json`);
    const testPath = join('tests', `${t.unit}.test.ts`);
    const request: GenerationRequestFile = {
      unit: t.unit,
      mode: 'adversarial',
      specText,
      facade,
      importSpecifier: SUBJECT_SPECIFIER,
    };
    await writeFile(join(opts.work, requestPath), JSON.stringify(request, null, 2), 'utf8');
    units.push({ unit: t.unit, impl, spec, requestPath, testPath });
  }

  const manifest: Manifest = {
    version: MANIFEST_VERSION,
    importSpecifier: SUBJECT_SPECIFIER,
    units,
  };
  await writeManifest(opts.work, manifest);
  return manifest;
}
