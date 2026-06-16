// Minimal YAML-frontmatter reader for a SKILL.md. We only need two fields, so
// this deliberately avoids a YAML dependency: the top-level `name` (to confirm a
// file on disk is OUR skill before touching it) and `metadata.version` (to report
// drift and decide whether an install is up to date). Anything fancier is out of
// scope; the source of truth for the skill body is the file itself.

export interface SkillFrontmatter {
  name?: string;
  version?: string;
}

/** Extract the text between the leading `---` fences, or '' if there is none. */
export function frontmatterBlock(text: string): string {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  return m ? m[1]! : '';
}

function unquote(raw: string): string {
  const v = raw.trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1);
  }
  return v;
}

/** Read `name` and `metadata.version` from a SKILL.md's frontmatter. */
export function parseSkillFrontmatter(text: string): SkillFrontmatter {
  const block = frontmatterBlock(text);
  if (!block) return {};
  const result: SkillFrontmatter = {};

  // Top-level `name:` (no leading indentation).
  const nameMatch = /^name:[ \t]*(.+)$/m.exec(block);
  if (nameMatch) result.name = unquote(nameMatch[1]!);

  // `version:` lives under the indented `metadata:` block; it is the only
  // `version` key in the frontmatter, so an indentation-aware match is enough.
  const versionMatch = /^[ \t]+version:[ \t]*(.+)$/m.exec(block);
  if (versionMatch) result.version = unquote(versionMatch[1]!);

  return result;
}

/** Whether a file's content is the testbotpro skill (by frontmatter name). */
export function isOurSkill(text: string, skillName: string): boolean {
  return parseSkillFrontmatter(text).name === skillName;
}
