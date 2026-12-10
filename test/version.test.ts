import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NAME, VERSION } from '../src/version.js';
import { parseSkillFrontmatter } from '../src/skill/frontmatter.js';

const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'),
) as { name: string; version: string };

const skillText = readFileSync(
  fileURLToPath(new URL('../skills/testbotpro/SKILL.md', import.meta.url)),
  'utf8',
);

describe('version', () => {
  it('reads name and version from package.json (no drift)', () => {
    expect(NAME).toBe(pkg.name);
    expect(VERSION).toBe(pkg.version);
  });

  it('exposes a semver-shaped version', () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('keeps SKILL.md metadata.version in sync with package.json', () => {
    // The skill installer ships this SKILL.md; a drift here would publish a skill
    // whose declared version disagrees with the CLI that installed it.
    expect(parseSkillFrontmatter(skillText).version).toBe(pkg.version);
  });
});
