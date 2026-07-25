import { describe, it, expect } from 'vitest';
import { buildSitemapXml } from '../../scripts/site/agentReadable.mjs';

// Black-box helpers derived from the spec ONLY.

const XML_DECL = '<?xml version="1.0" encoding="UTF-8"?>';
const SITEMAP_NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';

/** XML-escape the four characters the spec names, & first. */
function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Absolute URL = trimmed origin + absolute path, exactly one slash between. */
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

function makePage(overrides: Partial<Page>): Page {
  return {
    slug: 'x',
    path: '/x',
    mdEndpoint: '/x.md',
    title: 'X',
    description: '',
    updated: '',
    ...overrides,
  };
}

describe('buildSitemapXml (adversarial)', () => {
  it('starts with the exact XML declaration', () => {
    const out = buildSitemapXml({ url: 'https://example.com' }, []);
    expect(out.startsWith(XML_DECL)).toBe(true);
  });

  it('contains a <urlset> carrying the sitemap namespace', () => {
    const out = buildSitemapXml({ url: 'https://example.com' }, [
      makePage({ slug: 'index', path: '/' }),
    ]);
    expect(out).toContain('<urlset');
    expect(out).toContain(SITEMAP_NS);
    // The namespace should be part of the urlset opening tag.
    const urlsetOpen = out.slice(out.indexOf('<urlset'), out.indexOf('>', out.indexOf('<urlset')) + 1);
    expect(urlsetOpen).toContain(SITEMAP_NS);
    expect(out).toContain('</urlset>');
  });

  it('emits exactly one <url> and one <loc> per page, in order', () => {
    const site = { url: 'https://example.com' };
    const pages: Page[] = [
      makePage({ slug: 'index', path: '/' }),
      makePage({ slug: 'about', path: '/about' }),
      makePage({ slug: 'blog', path: '/blog' }),
    ];
    const out = buildSitemapXml(site, pages);

    expect(countOccurrences(out, '<url>')).toBe(pages.length);
    expect(countOccurrences(out, '<loc>')).toBe(pages.length);

    // <loc> values appear in page order.
    const locs = pages.map((p) => `<loc>${escapeXml(absoluteUrl(site.url, p.path))}</loc>`);
    let cursor = 0;
    for (const loc of locs) {
      const found = out.indexOf(loc, cursor);
      expect(found, `expected to find ${loc} at/after ${cursor}`).toBeGreaterThanOrEqual(cursor);
      cursor = found + loc.length;
    }
  });

  it('sets <loc> to trimmed site.url + page.path', () => {
    const site = { url: 'https://example.com' };
    const pages = [makePage({ slug: 'about', path: '/about' })];
    const out = buildSitemapXml(site, pages);
    expect(out).toContain('<loc>https://example.com/about</loc>');
  });

  it('includes <lastmod> equal to updated only when updated is non-empty', () => {
    const site = { url: 'https://example.com' };
    const pages: Page[] = [
      makePage({ slug: 'a', path: '/a', updated: '2024-01-02' }),
      makePage({ slug: 'b', path: '/b', updated: '' }),
    ];
    const out = buildSitemapXml(site, pages);

    // Exactly one page has a non-empty updated -> exactly one <lastmod>.
    expect(countOccurrences(out, '<lastmod>')).toBe(1);
    expect(out).toContain('<lastmod>2024-01-02</lastmod>');
  });

  it('omits <lastmod> entirely when every page has an empty updated', () => {
    const site = { url: 'https://example.com' };
    const pages: Page[] = [
      makePage({ slug: 'a', path: '/a', updated: '' }),
      makePage({ slug: 'b', path: '/b', updated: '' }),
    ];
    const out = buildSitemapXml(site, pages);
    expect(out).not.toContain('<lastmod>');
  });

  it('associates <lastmod> with the correct <url> block', () => {
    const site = { url: 'https://example.com' };
    const pages: Page[] = [
      makePage({ slug: 'a', path: '/a', updated: '' }),
      makePage({ slug: 'b', path: '/b', updated: '2024-05-06' }),
    ];
    const out = buildSitemapXml(site, pages);

    // Split into <url>...</url> blocks and check per-block presence.
    const blocks = out.match(/<url>[\s\S]*?<\/url>/g) ?? [];
    expect(blocks.length).toBe(2);
    const blockA = blocks.find((b) => b.includes('<loc>https://example.com/a</loc>'))!;
    const blockB = blocks.find((b) => b.includes('<loc>https://example.com/b</loc>'))!;
    expect(blockA).toBeTruthy();
    expect(blockB).toBeTruthy();
    expect(blockA).not.toContain('<lastmod>');
    expect(blockB).toContain('<lastmod>2024-05-06</lastmod>');
  });

  it('XML-escapes &, <, >, and " inside <loc>', () => {
    const site = { url: 'https://example.com' };
    const rawPath = '/q?a=1&b=2&x=<y>&z="w"';
    const pages = [makePage({ slug: 'q', path: rawPath })];
    const out = buildSitemapXml(site, pages);

    const expectedLoc = `<loc>${escapeXml(absoluteUrl(site.url, rawPath))}</loc>`;
    expect(out).toContain(expectedLoc);
    // Concretely, the ampersands became entities.
    expect(out).toContain('&amp;');
    expect(out).toContain('&lt;');
    expect(out).toContain('&gt;');
    expect(out).toContain('&quot;');
  });

  it('leaves no raw unescaped & when a path contains &', () => {
    const site = { url: 'https://example.com' };
    const pages = [makePage({ slug: 'q', path: '/q?a=1&b=2' })];
    const out = buildSitemapXml(site, pages);

    // Every & must be the start of a recognized entity.
    const bareAmp = /&(?!(?:amp|lt|gt|quot|apos);|#\d+;|#x[0-9a-fA-F]+;)/;
    expect(bareAmp.test(out)).toBe(false);
  });

  it('ends with exactly one trailing newline', () => {
    const out = buildSitemapXml({ url: 'https://example.com' }, [
      makePage({ slug: 'index', path: '/' }),
    ]);
    expect(out.endsWith('\n')).toBe(true);
    expect(out.endsWith('\n\n')).toBe(false);
    expect(/\n+$/.exec(out)?.[0]).toBe('\n');
  });

  it('does not throw and yields a valid empty urlset for an empty pages array', () => {
    let out = '';
    expect(() => {
      out = buildSitemapXml({ url: 'https://example.com' }, []);
    }).not.toThrow();
    expect(out.startsWith(XML_DECL)).toBe(true);
    expect(out).toContain(SITEMAP_NS);
    expect(out).toContain('</urlset>');
    expect(countOccurrences(out, '<url>')).toBe(0);
    expect(countOccurrences(out, '<loc>')).toBe(0);
    expect(out.endsWith('\n')).toBe(true);
    expect(out.endsWith('\n\n')).toBe(false);
  });

  it('the count of <loc> equals pages.length for a mixed batch', () => {
    const site = { url: 'https://example.com' };
    const pages: Page[] = [
      makePage({ slug: 'index', path: '/', updated: '2020-01-01' }),
      makePage({ slug: 'a', path: '/a' }),
      makePage({ slug: 'b', path: '/b', updated: '2021-02-02' }),
      makePage({ slug: 'c', path: '/c?x=1&y=2' }),
    ];
    const out = buildSitemapXml(site, pages);
    expect(countOccurrences(out, '<loc>')).toBe(pages.length);
  });
});
