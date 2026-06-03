import { readFile } from 'node:fs/promises';
import {
  AUTHORITY_BY_SOURCE,
  type SpecBundle,
  type SpecClaim,
  type SpecClaimKind,
  type SpecSource,
  specBundleSchema,
} from './schema.js';

/**
 * Parse a `spec.md` into a SpecBundle.
 *
 * Convention (documented, deterministic):
 *   # <unit name>
 *   > optional one-line description
 *
 *   ## Acceptance criteria   -> source 'acceptance' (authority 1)
 *   ## Should | Must         -> source 'spec' (authority 2), positive
 *   ## Should not | Must not  -> source 'spec' (authority 2), negative
 *   ## Behavior | Notes | Docs -> source 'docs' (authority 3)
 *   - bullet                  -> one claim
 *
 * A bullet is classified negative if its heading is a "should not" heading OR
 * the bullet text itself signals prohibition ("must not", "never", "reject",
 * "cannot", "should not"). Negative ("should NOT do Y") claims are first-class.
 */
export function parseSpecMarkdown(markdown: string): SpecBundle {
  const lines = markdown.split(/\r?\n/);

  let unit: string | undefined;
  let description: string | undefined;
  const claims: SpecClaim[] = [];

  // Section state, defaults apply to bullets that appear before any heading.
  let source: SpecSource = 'docs';
  let headingKind: SpecClaimKind = 'positive';

  for (const raw of lines) {
    const line = raw.trim();
    if (line === '') continue;

    const h1 = /^#\s+(.*)$/.exec(line);
    if (h1 && unit === undefined) {
      unit = h1[1]!.trim();
      continue;
    }

    if (description === undefined && line.startsWith('>')) {
      description = line.replace(/^>\s?/, '').trim() || undefined;
      continue;
    }

    const h2 = /^#{2,}\s+(.*)$/.exec(line);
    if (h2) {
      ({ source, headingKind } = classifyHeading(h2[1]!));
      continue;
    }

    const bullet = /^[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      const text = bullet[1]!.trim();
      if (text === '') continue;
      const kind: SpecClaimKind = isNegativeBullet(text) ? 'negative' : headingKind;
      claims.push({
        id: `${slug(unit ?? 'unit')}-${claims.length + 1}`,
        text,
        kind,
        source,
        authority: AUTHORITY_BY_SOURCE[source],
      });
    }
  }

  if (unit === undefined) {
    throw new Error('spec markdown has no "# <unit name>" heading');
  }

  return specBundleSchema.parse({ unit, description, claims });
}

/** Read and parse a spec markdown file from disk. */
export async function loadSpecFile(path: string): Promise<SpecBundle> {
  const markdown = await readFile(path, 'utf8');
  return parseSpecMarkdown(markdown);
}

function classifyHeading(headingRaw: string): { source: SpecSource; headingKind: SpecClaimKind } {
  const heading = headingRaw.toLowerCase();
  const negative = /should\s*not|must\s*not|shall\s*not|prohibit|reject/.test(heading);
  if (heading.includes('acceptance')) {
    return { source: 'acceptance', headingKind: negative ? 'negative' : 'positive' };
  }
  if (/should|must|shall|require|behav/.test(heading)) {
    return { source: 'spec', headingKind: negative ? 'negative' : 'positive' };
  }
  return { source: 'docs', headingKind: negative ? 'negative' : 'positive' };
}

function isNegativeBullet(text: string): boolean {
  return /\b(must not|should not|shall not|never|cannot|can't|reject|refuse|do not|don't)\b/i.test(
    text,
  );
}

function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
