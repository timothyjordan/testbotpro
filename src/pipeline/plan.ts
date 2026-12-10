import { mkdir, readFile, writeFile } from 'node:fs/promises';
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

const UNIT_MODES = ['adversarial', 'property'] as const satisfies readonly GenerationMode[];
const E2E_MODES = ['e2e-http', 'e2e-browser'] as const satisfies readonly GenerationMode[];
const CLI_MODES = ['e2e-cli'] as const satisfies readonly GenerationMode[];
export const PLANNABLE_MODES = [...UNIT_MODES, ...E2E_MODES, ...CLI_MODES] as const;
export type PlannableMode = (typeof PLANNABLE_MODES)[number];

/**
 * Deterministic, NO KEY. For each target × mode, build the spec + façade (unit)
 * or spec + HTTP contract (e2e) and write a per-(unit, mode) generation request
 * — never the implementation/handler source — plus a manifest. Whoever fills
 * the tests next (a clean subagent or a provider) only ever sees these requests.
 */
export async function runPlan(opts: PlanOptions): Promise<Manifest> {
  const requested = opts.modes ?? ['adversarial'];
  for (const mode of requested) {
    if (!(PLANNABLE_MODES as readonly GenerationMode[]).includes(mode)) {
      throw new Error(`mode "${mode}" cannot be planned; use one of: ${PLANNABLE_MODES.join(', ')}`);
    }
  }
  if (new Set(requested).size !== requested.length) throw new Error('duplicate modes');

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
      // e2e targets plan their requested e2e modes, defaulting to e2e-http.
      const e2eModes = requested.filter((m) =>
        (E2E_MODES as readonly GenerationMode[]).includes(m),
      );
      for (const mode of e2eModes.length ? e2eModes : ['e2e-http' as GenerationMode]) {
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
      const cliModes = requested.filter((m) =>
        (CLI_MODES as readonly GenerationMode[]).includes(m),
      );
      for (const mode of cliModes.length ? cliModes : ['e2e-cli' as GenerationMode]) {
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
    // The façade comes from the type source (a .d.ts or typed source); the
    // runtime under judge stays `impl`. They default to the same file.
    const facade = adapter.generateFacade(facadeSource); // once per target, shared across modes
    const unitModes = requested.filter((m) =>
      (UNIT_MODES as readonly GenerationMode[]).includes(m),
    );
    for (const mode of unitModes.length ? unitModes : ['adversarial' as GenerationMode]) {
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
  const requestPath = join('requests', `${r.unit}.${r.mode}.json`);
  const testPath = join('tests', `${r.unit}.${r.mode}${r.testFileExtension ?? '.test.ts'}`);
  const request: GenerationRequestFile = {
    unit: r.unit,
    mode: r.mode,
    ...(r.language ? { language: r.language } : {}),
    specText: r.specText,
    facade: r.facade,
    importSpecifier: r.importSpecifier,
  };
  await writeFile(join(work, requestPath), JSON.stringify(request, null, 2), 'utf8');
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
