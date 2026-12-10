import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { GenerationMode } from '../generate/types.js';
import { atomicWriteFile, resolveInside } from './paths.js';
import { MANIFEST_VERSION, type Manifest } from './types.js';

const MANIFEST_FILE = 'manifest.json';

const generationModeSchema = z.enum([
  'adversarial',
  'property',
  'e2e-http',
  'e2e-browser',
  'e2e-cli',
  'baseline',
]);

const unitEntrySchema = z.object({
  unit: z.string().min(1),
  mode: generationModeSchema,
  targetKind: z.enum(['unit', 'e2e-http', 'e2e-cli']),
  language: z.string().optional(),
  importSpecifier: z.string().optional(),
  impl: z.string().optional(),
  app: z.record(z.string(), z.unknown()).optional(),
  cli: z.record(z.string(), z.unknown()).optional(),
  env: z.record(z.string(), z.string()).optional(),
  spec: z.string(),
  requestPath: z.string(),
  testPath: z.string(),
});

const manifestSchema = z.object({
  version: z.literal(MANIFEST_VERSION),
  importSpecifier: z.string(),
  units: z.array(unitEntrySchema),
});

export async function writeManifest(work: string, manifest: Manifest): Promise<void> {
  await atomicWriteFile(join(work, MANIFEST_FILE), JSON.stringify(manifest, null, 2));
}

export async function readManifest(work: string): Promise<Manifest> {
  const path = join(work, MANIFEST_FILE);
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
  if (
    parsed !== null &&
    typeof parsed === 'object' &&
    'version' in parsed &&
    (parsed as { version: unknown }).version !== MANIFEST_VERSION
  ) {
    throw new Error(
      `unsupported manifest version ${String((parsed as { version: unknown }).version)} in ${path} ` +
        `(expected ${MANIFEST_VERSION}); re-run "testbotpro plan" to regenerate`,
    );
  }
  const result = manifestSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `invalid manifest in ${path}: ${result.error.issues.map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`).join('; ')}`,
    );
  }
  return result.data as unknown as Manifest;
}

export interface RequestEntry {
  unit: string;
  mode: GenerationMode;
  /** Language adapter id for unit/property targets (undefined for E2E or legacy manifests). */
  language?: string;
  /** Absolute path to the generation request (spec + facade, no implementation). */
  requestPath: string;
  /** Absolute path where the generated test file should be written. */
  testPath: string;
  importSpecifier: string;
}

/**
 * List planned generation requests with absolute paths, for an agent (or a
 * clean subagent) to fill. The agent reads each requestPath and writes testPath.
 */
export async function listRequests(work: string): Promise<RequestEntry[]> {
  const manifest = await readManifest(work);
  return manifest.units.map((u) => ({
    unit: u.unit,
    mode: u.mode,
    ...(u.language ? { language: u.language } : {}),
    requestPath: resolveInside(work, u.requestPath),
    testPath: resolveInside(work, u.testPath),
    importSpecifier: u.importSpecifier ?? manifest.importSpecifier,
  }));
}
