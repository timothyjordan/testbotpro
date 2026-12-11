import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NAME, VERSION } from '../src/version.js';
import { frontmatterBlock, parseSkillFrontmatter } from '../src/skill/frontmatter.js';

const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'),
) as { name: string; version: string };

const skillText = readFileSync(
  fileURLToPath(new URL('../skills/testbotpro/SKILL.md', import.meta.url)),
  'utf8',
);

const localSkillText = readFileSync(
  fileURLToPath(new URL('../.agents/skills/testbotpro/SKILL.md', import.meta.url)),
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

  it('keeps skills/testbotpro/SKILL.md metadata.version in sync with package.json', () => {
    // The skill installer ships this SKILL.md; a drift here would publish a skill
    // whose declared version disagrees with the CLI that installed it.
    expect(parseSkillFrontmatter(skillText).version).toBe(pkg.version);
  });
});

function hasMetadataInternalTrue(text: string): boolean {
  const block = frontmatterBlock(text);
  if (!block) return false;
  const lines = block.split(/\r?\n/);
  let inMetadata = false;
  for (const line of lines) {
    if (!inMetadata) {
      if (/^metadata:[ \t]*$/.test(line)) {
        inMetadata = true;
      }
      continue;
    }
    if (!line.trim() || /^[ \t]*#/.test(line)) continue;
    if (!/^[ \t]+/.test(line)) {
      inMetadata = false;
      continue;
    }
    if (/^[ \t]+internal:[ \t]*true[ \t]*(?:#.*)?$/.test(line)) {
      return true;
    }
  }
  return false;
}

describe('skill packaging', () => {
  it('does not keep a root SKILL.md (which causes npx skills clone fallbacks to copy the repo)', () => {
    expect(existsSync(fileURLToPath(new URL('../SKILL.md', import.meta.url)))).toBe(false);
  });

  it('keeps skills/testbotpro/SKILL.md and .agents/skills/testbotpro/SKILL.md identical', () => {
    expect(localSkillText).toBe(skillText);
  });

  it('keeps SKILL.md frontmatter YAML-valid for strict parsers like npx skills', () => {
    const block = frontmatterBlock(skillText);
    expect(block.length).toBeGreaterThan(0);
    expect(parseSkillFrontmatter(skillText).name).toBe('testbotpro');

    let descriptionValue: string | undefined;
    for (const rawLine of block.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const match = /^[ \t]*([A-Za-z0-9_-]+):(.*)$/.exec(rawLine);
      expect(match, `expected key: value line in frontmatter: ${rawLine}`).not.toBeNull();
      const [, key, rest] = match!;
      const value = rest!.trim();
      if (!value) continue; // mapping header (e.g. `metadata:`)
      if (key === 'description') descriptionValue = value;

      const isQuoted =
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"));
      const isBlockScalar = /^[|>][+-]?\d*$/.test(value);
      if (isQuoted || isBlockScalar) continue;

      // In YAML 1.2 plain scalars, `: ` (or trailing `:`) starts a nested mapping
      // and fails strict parsers (`Nested mappings are not allowed in compact mappings`).
      expect(value, `unquoted "${key}" contains ": " which breaks YAML parsing`).not.toMatch(
        /:\s|:\s*$/,
      );
      expect(value, `unquoted "${key}" contains " #" which YAML parses as a comment`).not.toMatch(
        /\s#/,
      );
      expect(value, `unquoted "${key}" starts with a YAML indicator character`).not.toMatch(
        /^[?:,\-[\]{}#&*!|>'"%@`]/,
      );
    }

    expect(descriptionValue).toBeDefined();
    expect(descriptionValue!.length).toBeLessThanOrEqual(1024);
  });

  it('marks every vendored .agents/skills directory as internal and tracks it in .agents/reporig.json', () => {
    expect(hasMetadataInternalTrue(skillText)).toBe(false);

    const reporig = JSON.parse(
      readFileSync(fileURLToPath(new URL('../.agents/reporig.json', import.meta.url)), 'utf8'),
    ) as {
      skills: {
        packs: Array<{ source: string; installedDirs: string[]; commitSha: string | null }>;
      };
    };

    const vendoredDirs = readdirSync(fileURLToPath(new URL('../.agents/skills', import.meta.url)), {
      withFileTypes: true,
    })
      .filter((entry) => entry.isDirectory() && entry.name !== 'testbotpro')
      .map((entry) => entry.name)
      .sort();

    const trackedDirs = [
      ...new Set([
        ...reporig.skills.packs.flatMap((pack) => pack.installedDirs),
        'reporig',
        'reporig-audit',
      ]),
    ].sort();

    expect(trackedDirs).toEqual(vendoredDirs);

    for (const pack of reporig.skills.packs) {
      expect(pack.commitSha, `${pack.source} missing commitSha`).toMatch(/^[0-9a-f]{40}$/);
    }

    for (const dir of vendoredDirs) {
      const vendoredSkillMd = readFileSync(
        fileURLToPath(new URL(`../.agents/skills/${dir}/SKILL.md`, import.meta.url)),
        'utf8',
      );
      expect(
        hasMetadataInternalTrue(vendoredSkillMd),
        `.agents/skills/${dir}/SKILL.md must set metadata.internal: true`,
      ).toBe(true);
    }

    const notices = readFileSync(
      fileURLToPath(new URL('../.agents/skills/THIRD_PARTY_NOTICES.md', import.meta.url)),
      'utf8',
    );
    for (const source of [...reporig.skills.packs.map((p) => p.source), 'timothyjordan/reporig']) {
      expect(
        notices,
        `.agents/skills/THIRD_PARTY_NOTICES.md must document license notice for ${source}`,
      ).toContain(`## ${source}`);
    }
  });
});
