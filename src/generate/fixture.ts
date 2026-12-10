import { getLanguageAdapter } from '../languages/registry.js';
import { extractTestCode } from './extract.js';
import type { GenerationRequest, GenerationResult, TestGenerator } from './types.js';

/**
 * A generator that returns pre-canned test code, keyed by `${unit}:${mode}`. Used
 * by the tool's own unit tests so the pipeline can be exercised end-to-end
 * without an API key or network.
 */
export class FixtureGenerator implements TestGenerator {
  constructor(private readonly fixtures: Record<string, string>) {}

  generate(req: GenerationRequest): Promise<GenerationResult> {
    const key = `${req.unit}:${req.mode}`;
    const raw = this.fixtures[key];
    if (raw === undefined) {
      return Promise.reject(new Error(`no fixture for ${key}`));
    }
    const preferredLang = req.language ? getLanguageAdapter(req.language).codeFenceLang : 'ts';
    return Promise.resolve({
      mode: req.mode,
      unit: req.unit,
      testCode: extractTestCode(raw, preferredLang),
      raw,
    });
  }
}
