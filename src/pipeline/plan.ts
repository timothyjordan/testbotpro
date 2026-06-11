import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { GenerationMode } from '../generate/types.js';
import { SUBJECT_SPECIFIER } from '../sandbox/execute.js';
import { generateFacade } from '../sandbox/facade.js';
import { parseSpecMarkdown } from '../spec/load.js';
import { writeManifest } from './manifest.js';
import { MANIFEST_VERSION, type GenerationRequestFile, type Manifest, type TargetInput, type UnitEntry } from './types.js';

export interface PlanOptions {
  targets: TargetInput[];
  work: string;
  /** Generation modes to plan per target. Default ['adversarial']. */
  modes?: GenerationMode[];
}

const PLANNABLE_MODES: GenerationMode[] = ['adversarial', 'property'];

/**
 * Deterministic, NO KEY. For each target × mode, build the spec + façade and
 * write a per-(unit, mode) generation request (spec + façade only, never the
 * implementation) plus a manifest into the work dir. Whoever fills the tests
 * next (a clean subagent on the host agent's billing, or a provider) only ever
 * sees these requests.
 */
export async function runPlan(opts: PlanOptions): Promise<Manifest> {
  const modes = opts.modes ?? ['adversarial'];
  for (const mode of modes) {
    if (!PLANNABLE_MODES.includes(mode)) {
      // baseline is the benchmark-only control: plan never ships impl source.
      throw new Error(`mode "${mode}" cannot be planned; use one of: ${PLANNABLE_MODES.join(', ')}`);
    }
  }
  if (new Set(modes).size !== modes.length) {
    throw new Error('duplicate modes');
  }

  await mkdir(join(opts.work, 'requests'), { recursive: true });
  await mkdir(join(opts.work, 'tests'), { recursive: true });

  const units: UnitEntry[] = [];
  for (const t of opts.targets) {
    const impl = resolve(t.impl);
    const spec = resolve(t.spec);
    const specText = await readFile(spec, 'utf8');
    parseSpecMarkdown(specText); // validate the spec up front
    const facade = generateFacade(impl); // once per target, shared across modes

    for (const mode of modes) {
      const requestPath = join('requests', `${t.unit}.${mode}.json`);
      const testPath = join('tests', `${t.unit}.${mode}.test.ts`);
      const request: GenerationRequestFile = {
        unit: t.unit,
        mode,
        specText,
        facade,
        importSpecifier: SUBJECT_SPECIFIER,
      };
      await writeFile(join(opts.work, requestPath), JSON.stringify(request, null, 2), 'utf8');
      units.push({ unit: t.unit, mode, impl, spec, requestPath, testPath });
    }
  }

  const manifest: Manifest = {
    version: MANIFEST_VERSION,
    importSpecifier: SUBJECT_SPECIFIER,
    units,
  };
  await writeManifest(opts.work, manifest);
  return manifest;
}
