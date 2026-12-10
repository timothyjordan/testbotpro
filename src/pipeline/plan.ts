import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { renderCliContract } from '../e2e/cliContract.js';
import { CLI_HANDLE_SIGNATURE, CLI_SPECIFIER } from '../e2e/cliHelper.js';
import { renderContract } from '../e2e/contract.js';
import { TARGET_HANDLE_SIGNATURE, TARGET_SPECIFIER } from '../e2e/targetHelper.js';
import type { GenerationMode } from '../generate/types.js';
import { resolveLanguageAdapter } from '../languages/registry.js';
import { SUBJECT_SPECIFIER } from '../sandbox/execute.js';
import { parseSpecMarkdown } from '../spec/load.js';
import { readManifest, writeManifest } from './manifest.js';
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

const UNIT_MODES = ['adversarial', 'property'] as const satisfies readonly GenerationMode[];
const E2E_MODES = ['e2e-http', 'e2e-browser'] as const satisfies readonly GenerationMode[];
const CLI_MODES = ['e2e-cli'] as const satisfies readonly GenerationMode[];
export const PLANNABLE_MODES = [...UNIT_MODES, ...E2E_MODES, ...CLI_MODES] as const;
export type PlannableMode = (typeof PLANNABLE_MODES)[number];

const PLANNED_REQUEST_FILE_RE =
  /^[^/\\]+\.(?:adversarial|property|e2e-http|e2e-browser|e2e-cli)\.json$/;
const PLANNED_TEST_FILE_RE =
  /^[^/\\]+\.(?:adversarial|property|e2e-http|e2e-browser|e2e-cli)\.[^/\\]+$/;

/**
 * Remove stale planned request and test files from an earlier testbotpro plan
 * without deleting unrelated user files if `work` points at a shared directory.
 */
async function cleanStalePlannedFiles(work: string): Promise<void> {
  if (!existsSync(join(work, 'manifest.json'))) return;

  try {
    const prev = await readManifest(work);
    for (const u of prev.units) {
      await rm(resolveInside(work, u.requestPath), { force: true });
      await rm(resolveInside(work, u.testPath), { force: true });
    }
  } catch {
    // Previous manifest may be from an older version or malformed; fall through
    // to cleaning testbotpro-named files below.
  }

  for (const [subDir, pattern] of [
    ['requests', PLANNED_REQUEST_FILE_RE],
    ['tests', PLANNED_TEST_FILE_RE],
  ] as const) {
    const dir = join(work, subDir);
    if (!existsSync(dir)) continue;
    for (const entry of await readdir(dir)) {
      if (pattern.test(entry)) {
        await rm(resolveInside(dir, entry), { force: true });
      }
    }
  }
}
function modesForTarget(t: TargetInput, requested: GenerationMode[]): GenerationMode[] {
  if (isE2ETarget(t)) {
    const e2eModes = requested.filter((m) => (E2E_MODES as readonly GenerationMode[]).includes(m));
    return e2eModes.length ? e2eModes : ['e2e-http'];
  }
  if (isCliTarget(t)) {
    const cliModes = requested.filter((m) => (CLI_MODES as readonly GenerationMode[]).includes(m));
    return cliModes.length ? cliModes : ['e2e-cli'];
  }
  const unitModes = requested.filter((m) => (UNIT_MODES as readonly GenerationMode[]).includes(m));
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
    if (!(PLANNABLE_MODES as readonly GenerationMode[]).includes(mode)) {
      throw new Error(`mode "${mode}" cannot be planned; use one of: ${PLANNABLE_MODES.join(', ')}`);
    }
  }
  if (new Set(requested).size !== requested.length) throw new Error('duplicate modes');

  // Validate targets and build all planned request payloads in memory before
  // mutating the work directory, so a bad spec or facade failure never wipes
  // an existing work dir.
  const seenPairs = new Set<string>();
  const planned: WriteRequestInput[] = [];
  for (const t of opts.targets) {
    assertSafeUnitName(t.unit);
    const targetModes = modesForTarget(t, requested);
    for (const mode of targetModes) {
      const key = `${t.unit}::${mode}`;
      if (seenPairs.has(key)) {
        throw new Error(`duplicate target for unit "${t.unit}" and mode "${mode}"`);
      }
      seenPairs.add(key);
    }

    const spec = resolve(t.spec);
    const specText = await readFile(spec, 'utf8');
    parseSpecMarkdown(specText); // validate the spec up front

    if (isE2ETarget(t)) {
      const app = { ...t.app, appDir: resolve(t.app.appDir) };
      const facade = `${TARGET_HANDLE_SIGNATURE}\n\n## HTTP contract\n${renderContract(app)}`;
      for (const mode of targetModes) {
        planned.push({
          unit: t.unit,
          mode,
          targetKind: 'e2e-http',
          spec,
          specText,
          facade,
          importSpecifier: TARGET_SPECIFIER,
          extra: { app },
        });
      }
      continue;
    }

    if (isCliTarget(t)) {
      const cli = { ...t.cli, appDir: resolve(t.cli.appDir) };
      const facade = `${CLI_HANDLE_SIGNATURE}\n\n## CLI contract\n${renderCliContract(cli)}`;
      for (const mode of targetModes) {
        planned.push({
          unit: t.unit,
          mode,
          targetKind: 'e2e-cli',
          spec,
          specText,
          facade,
          importSpecifier: CLI_SPECIFIER,
          extra: { cli },
        });
      }
      continue;
    }

    const impl = resolve(t.impl);
    const facadeSource = resolve(t.types ?? t.impl);
    const adapter = resolveLanguageAdapter({ language: t.language, filePath: facadeSource });
    // The facade comes from the type source (a .d.ts or typed source); the
    // runtime under judge stays `impl`. They default to the same file.
    const facade = adapter.generateFacade(facadeSource); // once per target, shared across modes
    for (const mode of targetModes) {
      planned.push({
        unit: t.unit,
        mode,
        targetKind: 'unit',
        language: adapter.id,
        testFileExtension: adapter.testFileExtension,
        spec,
        specText,
        facade,
        importSpecifier: adapter.subjectSpecifier,
        extra: { impl, ...(t.env ? { env: t.env } : {}) },
      });
    }
  }

  // Clear stale planned requests and tests from an earlier plan only after
  // every target has been validated and built cleanly.
  await cleanStalePlannedFiles(opts.work);
  await mkdir(join(opts.work, 'requests'), { recursive: true });
  await mkdir(join(opts.work, 'tests'), { recursive: true });

  const units: UnitEntry[] = [];
  for (const item of planned) {
    units.push(await writeRequest(opts.work, item));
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
  extra: Pick<UnitEntry, 'impl' | 'app' | 'cli' | 'env'>;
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
