import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildSitemapXml } from '../../scripts/site/agentReadable.mjs';

const XML_DECL = '<?xml version="1.0" encoding="UTF-8"?>';
const SITEMAP_NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function absoluteUrl(siteUrl: string, path: string): string {
  return siteUrl.replace(/\/+$/, '') + path;
}

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let idx = haystack.indexOf(needle);
  while (idx !== -1) {
    count += 1;
    idx = haystack.indexOf(needle, idx + needle.length);
  }
  return count;
}

interface Page {
  slug: string;
  path: string;
  mdEndpoint: string;
  title: string;
  description: string;
  updated: string;
}

// site.url: no trailing slash, no whitespace -> site.url + path has exactly one slash.
const siteUrlArb = fc
  .tuple(
    fc.constantFrom('https', 'http'),
    fc.stringMatching(/^[a-z][a-z0-9-]{0,20}(\.[a-z]{2,6})+$/),
  )
  .map(([scheme, host]) => `${scheme}://${host}`);

// A path segment that may contain XML-special characters, plus a leading slash.
const pathArb = fc
  .array(
    fc.string({
      unit: fc.constantFrom(...'abcABC012-_/?=&<>"'.split('')),
      minLength: 0,
      maxLength: 8,
    }),
    { minLength: 1, maxLength: 3 },
  )
  .map((segs) => '/' + segs.join('/'));

// updated: either empty, or a safe date-like string (no XML-special chars).
const updatedArb = fc.oneof(
  fc.constant(''),
  fc.stringMatching(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}Z)?$/),
);

const pageArb: fc.Arbitrary<Page> = fc.record({
  slug: fc.stringMatching(/^[a-z0-9]{1,10}$/),
  path: pathArb,
  updated: updatedArb,
}).map((p) => ({
  slug: p.slug,
  path: p.path,
  mdEndpoint: `/${p.slug}.md`,
  title: p.slug,
  description: '',
  updated: p.updated,
}));

const pagesArb = fc.array(pageArb, { minLength: 0, maxLength: 6 });

describe('buildSitemapXml (property)', () => {
  it('always starts with the XML declaration and carries the sitemap namespace', () => {
    fc.assert(
      fc.property(siteUrlArb, pagesArb, (url, pages) => {
        const out = buildSitemapXml({ url }, pages);
        expect(out.startsWith(XML_DECL)).toBe(true);
        expect(out).toContain(SITEMAP_NS);
        expect(out).toContain('</urlset>');
      }),
    );
  });

  it('emits exactly one <loc> per page', () => {
    fc.assert(
      fc.property(siteUrlArb, pagesArb, (url, pages) => {
        const out = buildSitemapXml({ url }, pages);
        expect(countOccurrences(out, '<loc>')).toBe(pages.length);
        expect(countOccurrences(out, '<url>')).toBe(pages.length);
      }),
    );
  });

  it('each <loc> is the XML-escaped trimmed-origin + path', () => {
    fc.assert(
      fc.property(siteUrlArb, pagesArb, (url, pages) => {
        const out = buildSitemapXml({ url }, pages);
        for (const p of pages) {
          const loc = `<loc>${escapeXml(absoluteUrl(url, p.path))}</loc>`;
          expect(out).toContain(loc);
        }
      }),
    );
  });

  it('never leaves a raw unescaped & in the output', () => {
    fc.assert(
      fc.property(siteUrlArb, pagesArb, (url, pages) => {
        const out = buildSitemapXml({ url }, pages);
        const bareAmp = /&(?!(?:amp|lt|gt|quot|apos);|#\d+;|#x[0-9a-fA-F]+;)/;
        expect(bareAmp.test(out)).toBe(false);
      }),
    );
  });

  it('has one <lastmod> per page with a non-empty updated, and none otherwise', () => {
    fc.assert(
      fc.property(siteUrlArb, pagesArb, (url, pages) => {
        const out = buildSitemapXml({ url }, pages);
        const withUpdated = pages.filter((p) => p.updated !== '').length;
        expect(countOccurrences(out, '<lastmod>')).toBe(withUpdated);
        for (const p of pages) {
          if (p.updated !== '') {
            expect(out).toContain(`<lastmod>${p.updated}</lastmod>`);
          }
        }
      }),
    );
  });

  it('always ends with exactly one trailing newline', () => {
    fc.assert(
      fc.property(siteUrlArb, pagesArb, (url, pages) => {
        const out = buildSitemapXml({ url }, pages);
        expect(out.endsWith('\n')).toBe(true);
        expect(out.endsWith('\n\n')).toBe(false);
      }),
    );
  });

  it('does not throw for any generated input, including empty pages', () => {
    fc.assert(
      fc.property(siteUrlArb, pagesArb, (url, pages) => {
        expect(() => buildSitemapXml({ url }, pages)).not.toThrow();
      }),
    );
  });
});
