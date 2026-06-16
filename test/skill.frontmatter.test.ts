import { describe, expect, it } from 'vitest';
import { isOurSkill, parseSkillFrontmatter } from '../src/skill/frontmatter.js';

const SKILL = `---
name: testbotpro
description: a one-line description with: a colon
license: Apache-2.0
metadata:
  version: "0.2.0"
  homepage: https://example.com
allowed-tools: Bash Read
---

# body
`;

describe('parseSkillFrontmatter', () => {
  it('reads the top-level name and nested metadata.version', () => {
    expect(parseSkillFrontmatter(SKILL)).toEqual({ name: 'testbotpro', version: '0.2.0' });
  });

  it('returns {} when there is no frontmatter', () => {
    expect(parseSkillFrontmatter('# just a heading')).toEqual({});
  });

  it('strips quotes and tolerates an unquoted version', () => {
    const t = `---\nname: x\nmetadata:\n  version: 1.2.3\n---\n`;
    expect(parseSkillFrontmatter(t)).toEqual({ name: 'x', version: '1.2.3' });
  });

  it('isOurSkill matches only the configured skill name', () => {
    expect(isOurSkill(SKILL, 'testbotpro')).toBe(true);
    expect(isOurSkill(SKILL, 'a14y')).toBe(false);
    expect(isOurSkill('no frontmatter', 'testbotpro')).toBe(false);
  });
});
