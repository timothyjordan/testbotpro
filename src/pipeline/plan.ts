import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { renderCliContract } from '../e2e/cliContract.js';
import { CLI_HANDLE_SIGNATURE, CLI_SPECIFIER } from '../e2e/cliHelper.js';
import { renderContract } from '../e2e/contract.js';
import { TARGET_HANDLE_SIGNATURE, TARGET_SPECIFIER } from '../e2e/targetHelper.js';
import type { GenerationMode } from '../generate/types.js';
import { resolveLanguageAdapter } from '../languages/registry.js';
import { SUBJECT_SPECIFIER } from '../sandbox/execute.js';
import { parseSpecMarkdown } from '../spec/load.js';
import { writeManifest } from './manifest.js';
import { assertSafeUnitName, resolveInside } from './paths.js';
import {
  MANIFEST_VERSION,
  isCliTarget,
  isE2ETarget,
  type GenerationRequestFile,
  type Manifest,
  type TargetInput,
  type UnitEntry,
} from './types.js';

export interface PlanOptions {
  targets: TargetInput[];
  work: string;
  /** Generation modes to plan. Each target keeps only the modes valid for its
   *  kind (unit: adversarial/property; e2e: e2e-http/e2e-browser); a target
   *  with no matching requested mode falls back to its default. */
  modes?: GenerationMode[];
}

const UNIT_MODES: GenerationMode[] = ['adversarial', 'property'];
const E2E_MODES: GenerationMode[] = ['e2e-http', 'e2e-browser'];
const CLI_MODES: GenerationMode[] = ['e2e-cli'];
const PLANNABLE_MODES = [...UNIT_MODES, ...E2E_MODES, ...CLI_MODES];

function modesForTarget(t: TargetInput, requested: GenerationMode[]): GenerationMode[] {
  if (isE2ETarget(t)) {
    const e2eModes = requested.filter((m) => E2E_MODES.includes(m));
    return e2eModes.length ? e2eModes : ['e2e-http'];
  }
  if (isCliTarget(t)) {
    const cliModes = requested.filter((m) => CLI_MODES.includes(m));
    return cliModes.length ? cliModes : ['e2e-cli'];
  }
  const unitModes = requested.filter((m) => UNIT_MODES.includes(m));
  return unitModes.length ? unitModes : ['adversarial'];
}

/**
 * Deterministic, NO KEY. For each target x mode, build the spec + facade (unit)
 * or spec + HTTP contract (e2e) and write a per-(unit, mode) generation request
 * (never the implementation/handler source) plus a manifest. Whoever fills
 * the tests next (a clean subagent or a provider) only ever sees these requests.
 */
export async function runPlan(opts: PlanOptions): Promise<Manifest> {
  const requested = opts.modes ?? ['adversarial'];
  for (const mode of requested) {
    if (!PLANNABLE_MODES.includes(mode)) {
      throw new Error(`mode "${mode}" cannot be planned; use one of: ${PLANNABLE_MODES.join(', ')}`);
    }
  }
  if (new Set(requested).size !== requested.length) throw new Error('duplicate modes');

  // Validate unit names and reject duplicate (unit, mode) pairs before
  // mutating the work directory so an invalid plan never wipes prior state.
  const seenPairs = new Set<string>();
  for (const t of opts.targets) {
    assertSafeUnitName(t.unit);
    for (const mode of modesForTarget(t, requested)) {
      const key = `${t.unit}::${mode}`;
      if (seenPairs.has(key)) {
        throw new Error(`duplicate target for unit "${t.unit}" and mode "${mode}"`);
      }
      seenPairs.add(key);
    }
  }

  // Clear stale requests and tests from any earlier plan so judge never
  // executes leftover test files.
  await rm(join(opts.work, 'requests'), { recursive: true, force: true });
  await rm(join(opts.work, 'tests'), { recursive: true, force: true });
  await mkdir(join(opts.work, 'requests'), { recursive: true });
  await mkdir(join(opts.work, 'tests'), { recursive: true });

  const units: UnitEntry[] = [];
  for (const t of opts.targets) {
    const spec = resolve(t.spec);
    const specText = await readFile(spec, 'utf8');
    parseSpecMarkdown(specText); // validate the spec up front

    if (isE2ETarget(t)) {
      const app = { ...t.app, appDir: resolve(t.app.appDir) };
      const facade = `${TARGET_HANDLE_SIGNATURE}\n\n## HTTP contract\n${renderContract(app)}`;
      for (const mode of modesForTarget(t, requested)) {
        units.push(
          await writeRequest(opts.work, {
            unit: t.unit,
            mode,
            targetKind: 'e2e-http',
            spec,
            specText,
            facade,
            importSpecifier: TARGET_SPECIFIER,
            extra: { app },
          }),
        );
      }
      continue;
    }

    if (isCliTarget(t)) {
      const cli = { ...t.cli, appDir: resolve(t.cli.appDir) };
      const facade = `${CLI_HANDLE_SIGNATURE}\n\n## CLI contract\n${renderCliContract(cli)}`;
      for (const mode of modesForTarget(t, requested)) {
        units.push(
          await writeRequest(opts.work, {
            unit: t.unit,
            mode,
            targetKind: 'e2e-cli',
            spec,
            specText,
            facade,
            importSpecifier: CLI_SPECIFIER,
            extra: { cli },
          }),
        );
      }
      continue;
    }

    const impl = resolve(t.impl);
    const facadeSource = resolve(t.types ?? t.impl);
    const adapter = resolveLanguageAdapter({ language: t.language, filePath: facadeSource });
    // The facade comes from the type source (a .d.ts or typed source); the
    // runtime under judge stays `impl`. They default to the same file.
    const facade = adapter.generateFacade(facadeSource); // once per target, shared across modes
    for (const mode of modesForTarget(t, requested)) {
      units.push(
        await writeRequest(opts.work, {
          unit: t.unit,
          mode,
          targetKind: 'unit',
          language: adapter.id,
          testFileExtension: adapter.testFileExtension,
          spec,
          specText,
          facade,
          importSpecifier: adapter.subjectSpecifier,
          extra: { impl },
        }),
      );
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

interface WriteRequestInput {
  unit: string;
  mode: GenerationMode;
  targetKind: UnitEntry['targetKind'];
  language?: string;
  testFileExtension?: string;
  spec: string;
  specText: string;
  facade: string;
  importSpecifier: string;
  extra: Pick<UnitEntry, 'impl' | 'app' | 'cli'>;
}

async function writeRequest(work: string, r: WriteRequestInput): Promise<UnitEntry> {
  assertSafeUnitName(r.unit);
  const requestPath = join('requests', `${r.unit}.${r.mode}.json`);
  const testPath = join('tests', `${r.unit}.${r.mode}${r.testFileExtension ?? '.test.ts'}`);
  const requestPathAbs = resolveInside(work, requestPath);
  resolveInside(work, testPath);
  const request: GenerationRequestFile = {
    unit: r.unit,
    mode: r.mode,
    ...(r.language ? { language: r.language } : {}),
    specText: r.specText,
    facade: r.facade,
    importSpecifier: r.importSpecifier,
  };
  await writeFile(requestPathAbs, JSON.stringify(request, null, 2), 'utf8');
  return {
    unit: r.unit,
    mode: r.mode,
    targetKind: r.targetKind,
    ...(r.language ? { language: r.language } : {}),
    importSpecifier: r.importSpecifier,
    spec: r.spec,
    requestPath,
    testPath,
    ...r.extra,
  };
}
