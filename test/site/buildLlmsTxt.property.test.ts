import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildLlmsTxt } from '../../scripts/site/agentReadable.mjs';

// Property tests derived from the spec + façade only.
//
// Invariants:
//  - first line is "# " + site.name
//  - a blockquote line "> " + site.tagline appears
//  - every page.title appears in the output
//  - every absolute page URL (site.url trimmed of one trailing slash + page.path)
//    appears in the output
//  - every absolute markdown-endpoint URL appears in the output
//  - the output ends with "\n" and not "\n\n"

interface Page {
  slug: string;
  path: string;
  mdEndpoint: string;
  title: string;
  description: string;
  updated: string;
}

// Build the absolute URL exactly as the spec describes, without calling any
// other unit under test.
function absUrl(siteUrl: string, path: string): string {
  return siteUrl.replace(/\/$/, '') + path;
}

// A slug-like token safe for a path segment.
const slugArb = fc
  .stringMatching(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .filter((s) => s.length > 0 && s.length <= 24);

// Single-line, non-empty text with no newlines (so containment checks are meaningful).
const lineTextArb = fc
  .string({ minLength: 1, maxLength: 40 })
  .map((s) => s.replace(/[\r\n]/g, ' ').trim())
  .filter((s) => s.length > 0);

// Description may be empty (per the contract) or arbitrary single-line text.
const descArb = fc.oneof(
  fc.constant(''),
  fc.string({ maxLength: 40 }).map((s) => s.replace(/[\r\n]/g, ' ')),
);

const pageArb: fc.Arbitrary<Page> = fc.record({
  slug: slugArb,
  title: lineTextArb,
  description: descArb,
  updated: fc.constant('2026-01-01'),
}).map(({ slug, title, description, updated }) => ({
  slug,
  path: `/${slug}`,
  mdEndpoint: `/${slug}.md`,
  title,
  description,
  updated,
}));

const siteArb = fc.record({
  name: lineTextArb,
  origin: fc.constantFrom(
    'https://example.com',
    'https://docs.example.org',
    'http://localhost:3000',
  ),
  trailingSlash: fc.boolean(),
  tagline: lineTextArb,
}).map(({ name, origin, trailingSlash, tagline }) => ({
  name,
  url: trailingSlash ? origin + '/' : origin,
  tagline,
}));

describe('buildLlmsTxt (property)', () => {
  it('starts with the H1 name and carries the tagline blockquote', () => {
    fc.assert(
      fc.property(siteArb, fc.array(pageArb, { maxLength: 8 }), (site, pages) => {
        const out = buildLlmsTxt(site, pages);
        expect(typeof out).toBe('string');
        expect(out.split('\n', 1)[0]).toBe('# ' + site.name);
        expect(out.split('\n')).toContain('> ' + site.tagline);
      }),
    );
  });

  it('contains every page title and every absolute page URL', () => {
    fc.assert(
      fc.property(siteArb, fc.array(pageArb, { minLength: 1, maxLength: 8 }), (site, pages) => {
        const out = buildLlmsTxt(site, pages);
        for (const p of pages) {
          expect(out).toContain(p.title);
          expect(out).toContain(absUrl(site.url, p.path));
          expect(out).toContain(absUrl(site.url, p.mdEndpoint));
        }
      }),
    );
  });

  it('always ends with exactly one trailing newline', () => {
    fc.assert(
      fc.property(siteArb, fc.array(pageArb, { maxLength: 8 }), (site, pages) => {
        const out = buildLlmsTxt(site, pages);
        expect(out.endsWith('\n')).toBe(true);
        expect(out.endsWith('\n\n')).toBe(false);
      }),
    );
  });

  it('never throws, including for an empty pages array', () => {
    fc.assert(
      fc.property(siteArb, fc.array(pageArb, { maxLength: 8 }), (site, pages) => {
        expect(() => buildLlmsTxt(site, pages)).not.toThrow();
      }),
    );
    fc.assert(
      fc.property(siteArb, (site) => {
        expect(() => buildLlmsTxt(site, [])).not.toThrow();
      }),
    );
  });
});
