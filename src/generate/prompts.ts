import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUBJECT_SPECIFIER } from '../sandbox/execute.js';
import type { GenerationMode, GenerationRequest } from './types.js';

const PROMPTS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'prompts');

const SYSTEM_FILES: Record<GenerationMode, string> = {
  adversarial: 'adversarial-spec-only.md',
  property: 'property-spec-only.md',
  'e2e-http': 'e2e-http-spec-only.md',
  'e2e-browser': 'e2e-browser-spec-only.md',
  'e2e-cli': 'e2e-cli-spec-only.md',
  baseline: 'baseline-impl-aware.md',
};

const cache = new Map<GenerationMode, string>();

/** The static system prompt for a mode (cached in-process; safe to prompt-cache). */
export function loadSystemPrompt(mode: GenerationMode): string {
  const cached = cache.get(mode);
  if (cached) return cached;
  const text = readFileSync(join(PROMPTS_DIR, SYSTEM_FILES[mode]), 'utf8').trim();
  cache.set(mode, text);
  return text;
}

/** The per-unit (volatile) user content — kept out of the cached system prefix. */
export function buildUserContent(req: GenerationRequest): string {
  const header =
    `Unit under test: ${req.unit}\n` +
    `Import it from the specifier \`${SUBJECT_SPECIFIER}\`.\n`;

  if (
    req.mode === 'adversarial' ||
    req.mode === 'property' ||
    req.mode === 'e2e-http' ||
    req.mode === 'e2e-browser' ||
    req.mode === 'e2e-cli'
  ) {
    const isE2E = req.mode === 'e2e-http' || req.mode === 'e2e-browser' || req.mode === 'e2e-cli';
    const facadeHeading = isE2E
      ? '## Target contract (the observable surface — all you may know)'
      : '## Façade (public declarations — all you may know about the code)';
    const closing =
      req.mode === 'property'
        ? 'Write the property-based Vitest test file now (every fc.assert seeded).'
        : req.mode === 'e2e-http'
          ? 'Write the end-to-end Vitest test file now, importing the app from `@target`.'
          : req.mode === 'e2e-browser'
            ? 'Write the Playwright spec now; the app base URL is preconfigured, so navigate with `page.goto(\'/\')`.'
            : req.mode === 'e2e-cli'
              ? 'Write the end-to-end Vitest test file now, driving the CLI through the `@cli` helper.'
              : 'Write the adversarial Vitest test file now.';
    return (
      `${header}\n` +
      `## Spec (source of truth for correctness)\n${req.specText ?? '(none provided)'}\n\n` +
      `${facadeHeading}\n` +
      '```ts\n' +
      `${req.facade ?? '(none provided)'}\n` +
      '```\n\n' +
      closing
    );
  }

  return (
    `${header}\n` +
    `## Implementation\n` +
    '```ts\n' +
    `${req.implementationSource ?? '(none provided)'}\n` +
    '```\n\n' +
    `Write the Vitest test file now.`
  );
}
