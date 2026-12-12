import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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

const canonicalHookText = readFileSync(
  fileURLToPath(new URL('../harness/claude/hooks/stop-testbotpro.mjs', import.meta.url)),
  'utf8',
);

function listRelativeFiles(rootDir: string, prefix = ''): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(rootDir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      results.push(...listRelativeFiles(join(rootDir, entry.name), rel));
    } else if (entry.isFile()) {
      results.push(rel);
    }
  }
  return results.sort();
}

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

  it('keeps skills/testbotpro/ and .agents/skills/testbotpro/ byte-identical across all files', () => {
    const publishedDir = fileURLToPath(new URL('../skills/testbotpro', import.meta.url));
    const localDir = fileURLToPath(new URL('../.agents/skills/testbotpro', import.meta.url));
    const publishedFiles = listRelativeFiles(publishedDir);
    const localFiles = listRelativeFiles(localDir);

    expect(publishedFiles).toEqual([
      'SKILL.md',
      'references/init.md',
      'scripts/stop-testbotpro.mjs',
    ]);
    expect(localFiles).toEqual(publishedFiles);
    expect(localSkillText).toBe(skillText);

    for (const rel of publishedFiles) {
      const pubContent = readFileSync(join(publishedDir, rel), 'utf8');
      const locContent = readFileSync(join(localDir, rel), 'utf8');
      expect(locContent, `.agents/skills/testbotpro/${rel} drifted from skills/testbotpro/${rel}`).toBe(
        pubContent,
      );
    }
  });

  it('keeps bundled skills/testbotpro/scripts/stop-testbotpro.mjs byte-identical to harness hook', () => {
    const bundledHook = readFileSync(
      fileURLToPath(new URL('../skills/testbotpro/scripts/stop-testbotpro.mjs', import.meta.url)),
      'utf8',
    );
    expect(bundledHook).toBe(canonicalHookText);
  });

  it('routes /testbotpro init in SKILL.md to references/init.md', () => {
    expect(skillText).toContain('/testbotpro init');
    expect(skillText).toContain('references/init.md');
  });

  it('documents expanded absolute paths, scoped global hook paths, and executable git hooks in references/init.md', () => {
    const initDoc = readFileSync(
      fileURLToPath(new URL('../skills/testbotpro/references/init.md', import.meta.url)),
      'utf8',
    );
    expect(initDoc).toMatch(/For a repo hook:/);
    expect(initDoc).toMatch(/For a global hook:/);
    expect(initDoc).toMatch(/never point at a repo-relative `node_modules\/` path/i);
    expect(initDoc).toMatch(/absolute path/i);
    expect(initDoc).toContain('#!/bin/sh');
    expect(initDoc).toContain('chmod +x');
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
        packs: Array<{
          source: string;
          url?: string;
          installedDirs: string[];
          commitSha: string | null;
        }>;
      };
    };

    const disallowedCopyleftRepos = ['trailofbits/skills'];
    for (const pack of reporig.skills.packs) {
      const repoSlug = pack.source.split('#')[0]!.toLowerCase();
      expect(
        disallowedCopyleftRepos,
        `${pack.source} is a disallowed copyleft/ShareAlike skill pack`,
      ).not.toContain(repoSlug);
      if (pack.url) {
        for (const blocked of disallowedCopyleftRepos) {
          expect(
            pack.url.toLowerCase(),
            `${pack.source} URL points to disallowed copyleft/ShareAlike repo ${blocked}`,
          ).not.toContain(blocked);
        }
      }
    }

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

    const allowedPermissiveLicenses = new Set([
      'MIT',
      'Apache-2.0',
      'BSD-2-Clause',
      'BSD-3-Clause',
      'ISC',
      '0BSD',
      'Unlicense',
    ]);

    for (const dir of vendoredDirs) {
      const vendoredSkillMd = readFileSync(
        fileURLToPath(new URL(`../.agents/skills/${dir}/SKILL.md`, import.meta.url)),
        'utf8',
      );
      expect(
        hasMetadataInternalTrue(vendoredSkillMd),
        `.agents/skills/${dir}/SKILL.md must set metadata.internal: true`,
      ).toBe(true);

      const fm = frontmatterBlock(vendoredSkillMd);
      const licMatch = /^license:[ \t]*(.+)$/m.exec(fm);
      if (licMatch) {
        const declared = licMatch[1]!.trim().replace(/^["']|["']$/g, '');
        expect(
          allowedPermissiveLicenses.has(declared),
          `.agents/skills/${dir}/SKILL.md declares non-permissive license "${declared}"`,
        ).toBe(true);
      }
    }

    const notices = readFileSync(
      fileURLToPath(new URL('../.agents/skills/THIRD_PARTY_NOTICES.md', import.meta.url)),
      'utf8',
    );
    const noticeSections = new Map<string, string>();
    // Split on top-level `## ` headers outside code fences so embedded `## License` inside ```text blocks stays intact.
    const lines = notices.split(/\r?\n/);
    let currentHeader: string | null = null;
    let currentLines: string[] = [];
    let inFence = false;
    for (const line of lines) {
      if (line.startsWith('```')) inFence = !inFence;
      if (!inFence && line.startsWith('## ')) {
        if (currentHeader) noticeSections.set(currentHeader, currentLines.join('\n'));
        currentHeader = line.slice(3).trim();
        currentLines = [];
      } else if (currentHeader) {
        currentLines.push(line);
      }
    }
    if (currentHeader) noticeSections.set(currentHeader, currentLines.join('\n'));

    const expectedSources = [...reporig.skills.packs.map((p) => p.source), 'timothyjordan/reporig'];
    expect([...noticeSections.keys()].sort()).toEqual([...expectedSources].sort());

    for (const source of expectedSources) {
      const body = noticeSections.get(source);
      expect(
        body,
        `.agents/skills/THIRD_PARTY_NOTICES.md must document license notice for ${source}`,
      ).toBeDefined();
      const licLine = /^- \*\*License:\*\*[ \t]*([A-Za-z0-9.-]+)/m.exec(body!);
      expect(
        licLine,
        `.agents/skills/THIRD_PARTY_NOTICES.md section "${source}" missing "- **License:** <SPDX>"`,
      ).not.toBeNull();
      expect(
        allowedPermissiveLicenses.has(licLine![1]!),
        `.agents/skills/THIRD_PARTY_NOTICES.md section "${source}" uses non-permissive license "${licLine![1]}"`,
      ).toBe(true);
      expect(
        body,
        `.agents/skills/THIRD_PARTY_NOTICES.md section "${source}" must include verbatim license text block`,
      ).toContain('```text\n');
    }
  });
});
