import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parseSkillFrontmatter } from './frontmatter.js';
import { SKILL_FILENAME } from './registry.js';

/** Env var pointing at an alternate SKILL.md path (tests / advanced use). */
export const SKILL_SOURCE_ENV = 'TESTBOTPRO_SKILL_SOURCE';

export interface SkillSource {
  /** Absolute path the content was read from. */
  path: string;
  /** Full SKILL.md text to install. */
  text: string;
  /** Frontmatter `metadata.version`, if present. */
  version?: string;
}

/**
 * Resolve the bundled `SKILL.md` shipped alongside this CLI. This module lives at
 * `src/skill/source.ts` in dev and `dist/skill/source.js` once built; both sit two
 * levels under the package root, where `SKILL.md` is published (see package.json
 * `files`). So the installed skill always matches the CLI version that wrote it,
 * with no network. An absolute path in `TESTBOTPRO_SKILL_SOURCE` overrides this.
 */
export function resolveSkillSourcePath(env: Record<string, string | undefined> = process.env): string {
  const override = env[SKILL_SOURCE_ENV]?.trim();
  if (override) return override;
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, '..', '..', SKILL_FILENAME);
}

/** Read the bundled SKILL.md (or the override) and its declared version. */
export function readSkillSource(env: Record<string, string | undefined> = process.env): SkillSource {
  const path = resolveSkillSourcePath(env);
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new Error(
      `could not read the bundled skill at ${path}. ` +
        `Set ${SKILL_SOURCE_ENV} to a SKILL.md path, or reinstall testbotpro.`,
    );
  }
  return { path, text, version: parseSkillFrontmatter(text).version };
}
