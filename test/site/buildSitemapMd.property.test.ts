import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildSitemapMd } from '../../scripts/site/agentReadable.mjs';

// Property-based black-box tests derived from the spec + facade only.

type Page = {
  slug: string;
  path: string;
  mdEndpoint: string;
  title: string;
  description: string;
  updated: string;
};

// Titles: non-empty, no newlines, no markdown link punctuation that would
// confuse containment assertions.
const titleArb = fc
  .string({ minLength: 1, maxLength: 24 })
  .map((s) => s.replace(/[\r\n[\]()]/g, '_'))
  .filter((s) => s.trim().length > 0);

const slugArb = fc
  .string({ minLength: 1, maxLength: 12 })
  .map((s) => s.replace(/[^a-zA-Z0-9]/g, '') || 'p');

// updated: either empty, or a plausible non-empty ISO-ish date string.
const updatedArb = fc.oneof(
  fc.constant(''),
  fc
    .string({ minLength: 1, maxLength: 12 })
    .map((s) => s.replace(/[\r\n]/g, '').trim())
    .filter((s) => s.length > 0),
);

const pageArb: fc.Arbitrary<Page> = fc.record({
  slug: slugArb,
  title: titleArb,
  updated: updatedArb,
}).map(({ slug, title, updated }) => ({
  slug,
  path: `/${slug}`,
  mdEndpoint: `/${slug}.md`,
  title,
  description: '',
  updated,
}));

const siteArb = fc.record({
  name: fc.string({ minLength: 1, maxLength: 16 }).map((s) => s.replace(/[\r\n]/g, ' ')),
  url: fc.constantFrom(
    'https://acme.example',
    'https://acme.example/',
    'http://localhost:3000',
    'https://sub.domain.test',
  ),
});

describe('buildSitemapMd — properties', () => {
  it('always begins with `# Sitemap` and ends with exactly one trailing newline', () => {
    fc.assert(
      fc.property(siteArb, fc.array(pageArb, { maxLength: 8 }), (site, pages) => {
        const out = buildSitemapMd(site, pages);
        expect(out.startsWith('# Sitemap')).toBe(true);
        expect(out.endsWith('\n')).toBe(true);
        expect(out.endsWith('\n\n')).toBe(false);
      }),
    );
  });

  it('never throws, including for empty pages arrays', () => {
    fc.assert(
      fc.property(siteArb, fc.array(pageArb, { maxLength: 8 }), (site, pages) => {
        expect(() => buildSitemapMd(site, pages)).not.toThrow();
      }),
    );
  });

  it('output contains every page title', () => {
    fc.assert(
      fc.property(siteArb, fc.array(pageArb, { minLength: 1, maxLength: 8 }), (site, pages) => {
        const out = buildSitemapMd(site, pages);
        for (const p of pages) {
          expect(out).toContain(p.title);
        }
      }),
    );
  });

  it('a page with empty updated never yields "updated " on its bullet; a non-empty one does', () => {
    // Single-page framing isolates the bullet so the assertion is unambiguous.
    fc.assert(
      fc.property(pageArb, (page) => {
        const site = { name: 'Acme', url: 'https://acme.example' };

        const emptyPage: Page = { ...page, updated: '' };
        const emptyOut = buildSitemapMd(site, [emptyPage]);
        // The bullet line for this title must carry no "updated " substring.
        const emptyLine = emptyOut
          .split('\n')
          .find((l) => l.includes(`[${emptyPage.title}]`));
        expect(emptyLine).toBeDefined();
        expect(emptyLine!.includes('updated ')).toBe(false);

        // With a non-empty updated, the bullet must carry the suffix.
        const stamp = '2026-05-06';
        const updPage: Page = { ...page, updated: stamp };
        const updOut = buildSitemapMd(site, [updPage]);
        const updLine = updOut
          .split('\n')
          .find((l) => l.includes(`[${updPage.title}]`));
        expect(updLine).toBeDefined();
        expect(updLine!.includes('updated ')).toBe(true);
        expect(updLine!).toContain(` — updated ${stamp}`);
      }),
    );
  });

  it('every page links to the absolute canonical URL and md endpoint built from site.url', () => {
    fc.assert(
      fc.property(siteArb, fc.array(pageArb, { minLength: 1, maxLength: 6 }), (site, pages) => {
        const out = buildSitemapMd(site, pages);
        const origin = site.url.replace(/\/+$/, '');
        for (const p of pages) {
          expect(out).toContain(`(${origin}${p.path})`);
          expect(out).toContain(`(${origin}${p.mdEndpoint})`);
        }
      }),
    );
  });
});
