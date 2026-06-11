import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Classifier, ClassifyRequestFile } from '../classify/types.js';

export interface ClassifyEntry {
  findingId: string;
  /** Absolute path to the classification request (spec-side evidence only). */
  requestPath: string;
  /** Absolute path where the verdict JSON must be written. */
  responsePath: string;
}

/**
 * List pending classification requests with absolute paths, for the in-agent
 * path: the host agent reads each request (impl-free by construction) and
 * writes the verdict JSON to responsePath, then runs `report`.
 */
export async function listClassifyRequests(work: string): Promise<ClassifyEntry[]> {
  const dir = join(work, 'classify', 'requests');
  let files: string[];
  try {
    files = await readdir(dir);
  } catch {
    return []; // judge has not run (or found no candidate bugs)
  }

  const entries: ClassifyEntry[] = [];
  for (const file of files.filter((f) => f.endsWith('.json')).sort()) {
    const request = JSON.parse(await readFile(join(dir, file), 'utf8')) as ClassifyRequestFile;
    entries.push({
      findingId: request.findingId,
      requestPath: resolve(work, 'classify', 'requests', file),
      responsePath: resolve(work, request.responsePath),
    });
  }
  return entries;
}

/**
 * The provider-fill step (CI / headless). For each classification request, ask
 * the classifier for a verdict and write it to the response path. Invalid
 * outcomes are recorded explicitly so `report` caps instead of guessing.
 */
export async function runClassify(work: string, classifier: Classifier): Promise<number> {
  const dir = join(work, 'classify', 'requests');
  let files: string[];
  try {
    files = (await readdir(dir)).filter((f) => f.endsWith('.json')).sort();
  } catch {
    return 0;
  }

  for (const file of files) {
    const request = JSON.parse(await readFile(join(dir, file), 'utf8')) as ClassifyRequestFile;
    const outcome = await classifier.classify(request);
    await writeFile(
      join(work, request.responsePath),
      JSON.stringify(outcome, null, 2),
      'utf8',
    );
  }
  return files.length;
}
