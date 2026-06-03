import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Manifest } from './types.js';

const MANIFEST_FILE = 'manifest.json';

export async function writeManifest(work: string, manifest: Manifest): Promise<void> {
  await writeFile(join(work, MANIFEST_FILE), JSON.stringify(manifest, null, 2), 'utf8');
}

export async function readManifest(work: string): Promise<Manifest> {
  return JSON.parse(await readFile(join(work, MANIFEST_FILE), 'utf8')) as Manifest;
}
