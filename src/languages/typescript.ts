import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runGeneratedTest, SUBJECT_SPECIFIER } from '../sandbox/execute.js';
import { generateFacade } from '../sandbox/facade.js';
import { importBarrierLint } from '../triage/importLint.js';
import { classifyFailureMessage, extractTestBlocks } from '../triage/mechanical.js';
import type { LanguageAdapter, UnitGenerationMode } from './types.js';

const PROMPTS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'prompts');

const TS_SYSTEM_FILES: Record<UnitGenerationMode, string> = {
  adversarial: 'adversarial-spec-only.md',
  property: 'property-spec-only.md',
  baseline: 'baseline-impl-aware.md',
};

const promptCache = new Map<UnitGenerationMode, string>();

function loadTypeScriptSystemPrompt(mode: UnitGenerationMode): string {
  const cached = promptCache.get(mode);
  if (cached) return cached;
  const text = readFileSync(join(PROMPTS_DIR, TS_SYSTEM_FILES[mode]), 'utf8').trim();
  promptCache.set(mode, text);
  return text;
}

/**
 * Determinism lint for fast-check property tests: an `fc.assert` without a
 * fixed `seed` can produce a different counterexample on each reproduction run.
 */
export function seedLint(testCode: string): string[] {
  if (/\bfc\.assert\s*\(/.test(testCode) && !/\bseed\s*:/.test(testCode)) {
    return ['fc.assert without a fixed seed — property runs are not reproducible'];
  }
  return [];
}

/** Reference LanguageAdapter for TypeScript and JavaScript unit/property targets. */
export const typescriptAdapter: LanguageAdapter = {
  id: 'typescript',
  extensions: [
    '.d.ts',
    '.d.mts',
    '.d.cts',
    '.ts',
    '.tsx',
    '.mts',
    '.cts',
    '.js',
    '.jsx',
    '.mjs',
    '.cjs',
  ],
  testFileExtension: '.test.ts',
  codeFenceLang: 'ts',
  subjectSpecifier: SUBJECT_SPECIFIER,
  generateFacade,
  runUnitTest: runGeneratedTest,
  lintBarrier: importBarrierLint,
  extractTestBlocks,
  classifyFailure: classifyFailureMessage,
  loadSystemPrompt: loadTypeScriptSystemPrompt,
  buildClosingInstruction(mode: UnitGenerationMode): string {
    if (mode === 'property') {
      return 'Write the property-based Vitest test file now (every fc.assert seeded).';
    }
    if (mode === 'baseline') {
      return 'Write the Vitest test file now.';
    }
    return 'Write the adversarial Vitest test file now.';
  },
  lintTestHygiene: seedLint,
};
