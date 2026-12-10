import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLI_SPECIFIER } from '../e2e/cliHelper.js';
import { TARGET_SPECIFIER } from '../e2e/targetHelper.js';
import { DEFAULT_LANGUAGE_ID, getLanguageAdapter } from '../languages/registry.js';
import type { UnitGenerationMode } from '../languages/types.js';
import { SUBJECT_SPECIFIER } from '../sandbox/execute.js';
import type { GenerationMode, GenerationRequest } from './types.js';

const PROMPTS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'prompts');

const E2E_SYSTEM_FILES: Record<'e2e-http' | 'e2e-browser' | 'e2e-cli', string> = {
  'e2e-http': 'e2e-http-spec-only.md',
  'e2e-browser': 'e2e-browser-spec-only.md',
  'e2e-cli': 'e2e-cli-spec-only.md',
};

const e2eCache = new Map<string, string>();

function isUnitMode(mode: GenerationMode): mode is UnitGenerationMode {
  return mode === 'adversarial' || mode === 'property' || mode === 'baseline';
}

/** The static system prompt for a mode (cached in-process; safe to prompt-cache). */
export function loadSystemPrompt(mode: GenerationMode, language?: string): string {
  if (isUnitMode(mode)) {
    return getLanguageAdapter(language ?? DEFAULT_LANGUAGE_ID).loadSystemPrompt(mode);
  }
  const cached = e2eCache.get(mode);
  if (cached) return cached;
  const text = readFileSync(join(PROMPTS_DIR, E2E_SYSTEM_FILES[mode]), 'utf8').trim();
  e2eCache.set(mode, text);
  return text;
}

/** The per-unit (volatile) user content — kept out of the cached system prefix. */
export function buildUserContent(req: GenerationRequest): string {
  const isE2E = req.mode === 'e2e-http' || req.mode === 'e2e-browser' || req.mode === 'e2e-cli';
  const adapter = isE2E ? undefined : getLanguageAdapter(req.language ?? DEFAULT_LANGUAGE_ID);
  const importSpec =
    req.mode === 'e2e-http'
      ? TARGET_SPECIFIER
      : req.mode === 'e2e-cli'
        ? CLI_SPECIFIER
        : req.mode === 'e2e-browser'
          ? undefined
          : (adapter?.subjectSpecifier ?? SUBJECT_SPECIFIER);
  const fenceLang = adapter?.codeFenceLang ?? 'ts';

  const header =
    `Unit under test: ${req.unit}\n` +
    (importSpec ? `Import it from the specifier \`${importSpec}\`.\n` : '');

  if (
    req.mode === 'adversarial' ||
    req.mode === 'property' ||
    req.mode === 'e2e-http' ||
    req.mode === 'e2e-browser' ||
    req.mode === 'e2e-cli'
  ) {
    const facadeHeading = isE2E
      ? '## Target contract (the observable surface — all you may know)'
      : '## Façade (public declarations — all you may know about the code)';
    const closing = adapter
      ? adapter.buildClosingInstruction(req.mode as UnitGenerationMode)
      : req.mode === 'e2e-http'
        ? 'Write the end-to-end Vitest test file now, importing the app from `@target`.'
        : req.mode === 'e2e-browser'
          ? 'Write the Playwright spec now; the app base URL is preconfigured, so navigate with `page.goto(\'/\')`.'
          : 'Write the end-to-end Vitest test file now, driving the CLI through the `@cli` helper.';
    return (
      `${header}\n` +
      `## Spec (source of truth for correctness)\n${req.specText ?? '(none provided)'}\n\n` +
      `${facadeHeading}\n` +
      '```' +
      `${fenceLang}\n` +
      `${req.facade ?? '(none provided)'}\n` +
      '```\n\n' +
      closing
    );
  }

  return (
    `${header}\n` +
    `## Implementation\n` +
    '```' +
    `${fenceLang}\n` +
    `${req.implementationSource ?? '(none provided)'}\n` +
    '```\n\n' +
    `${adapter!.buildClosingInstruction('baseline')}`
  );
}
