import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readSkillSource, resolveSkillSourcePath, SKILL_SOURCE_ENV } from '../src/skill/source.js';

let dir: string;
let override: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'tbp-skillsrc-'));
  override = join(dir, 'SKILL.md');
  writeFileSync(override, '---\nname: testbotpro\nmetadata:\n  version: "1.0.0"\n---\nhi\n');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('skill source resolution', () => {
  it('honors the TESTBOTPRO_SKILL_SOURCE override', () => {
    const env = { [SKILL_SOURCE_ENV]: override };
    expect(resolveSkillSourcePath(env)).toBe(override);
    const src = readSkillSource(env);
    expect(src.text).toContain('name: testbotpro');
    expect(src.version).toBe('1.0.0');
  });

  it('resolves the bundled SKILL.md (two levels up) by default', () => {
    const p = resolveSkillSourcePath({});
    expect(p.endsWith('SKILL.md')).toBe(true);
    // The repo ships SKILL.md at the package root, so the default read works.
    const src = readSkillSource({});
    expect(src.text).toContain('name: testbotpro');
    expect(src.version).toBeDefined();
  });

  it('throws a helpful error when the source path is missing', () => {
    expect(() => readSkillSource({ [SKILL_SOURCE_ENV]: join(dir, 'nope.md') })).toThrow(
      /could not read the bundled skill/,
    );
  });
});
