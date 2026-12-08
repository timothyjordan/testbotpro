import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { extractTestCode } from '../generate/extract.js';
import { resolveProvider } from '../generate/providers/resolve.js';
import type { TestGenerator } from '../generate/types.js';
import { getLanguageAdapter } from '../languages/registry.js';
import { readManifest } from './manifest.js';
import type { GenerationRequestFile } from './types.js';

export interface GenerateOptions {
  work: string;
}

/**
 * The provider-fill step (used by CI / headless `run`). Reads each generation
 * request and writes the test file the request asks for. This is the ONLY step
 * that needs a model; in the in-agent flow it is replaced by a clean subagent
 * writing the same test files, with no key.
 */
export async function runGenerate(
  opts: GenerateOptions,
  provider: TestGenerator = resolveProvider(),
): Promise<void> {
  const manifest = await readManifest(opts.work);
  for (const u of manifest.units) {
    const request = JSON.parse(
      await readFile(join(opts.work, u.requestPath), 'utf8'),
    ) as GenerationRequestFile;
    const result = await provider.generate({
      unit: request.unit,
      mode: request.mode,
      ...(request.language ? { language: request.language } : {}),
      specText: request.specText,
      facade: request.facade,
    });
    const preferredLang = request.language ? getLanguageAdapter(request.language).codeFenceLang : 'ts';
    // Providers already extract, but this is the last line of defense for ANY
    // generator (fixture, custom TestGenerator) before code reaches disk.
    await writeFile(
      join(opts.work, u.testPath),
      extractTestCode(result.testCode, preferredLang),
      'utf8',
    );
  }
}
