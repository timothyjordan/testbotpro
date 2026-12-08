import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { GenerationMode } from '../generate/types.js';
import type { Manifest } from './types.js';

const MANIFEST_FILE = 'manifest.json';

export async function writeManifest(work: string, manifest: Manifest): Promise<void> {
  await writeFile(join(work, MANIFEST_FILE), JSON.stringify(manifest, null, 2), 'utf8');
}

export async function readManifest(work: string): Promise<Manifest> {
  return JSON.parse(await readFile(join(work, MANIFEST_FILE), 'utf8')) as Manifest;
}

export interface RequestEntry {
  unit: string;
  mode: GenerationMode;
  /** Language adapter id for unit/property targets (undefined for E2E or legacy manifests). */
  language?: string;
  /** Absolute path to the generation request (spec + façade, no implementation). */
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
    requestPath: resolve(work, u.requestPath),
    testPath: resolve(work, u.testPath),
    importSpecifier: u.importSpecifier ?? manifest.importSpecifier,
  }));
}
