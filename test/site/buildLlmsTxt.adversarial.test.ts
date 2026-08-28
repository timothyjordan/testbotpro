import { describe, it, expect } from 'vitest';
import { buildLlmsTxt } from '../../scripts/site/agentReadable.mjs';

// Black-box tests derived from the spec + façade only.
//
// Contract recap:
//  buildLlmsTxt(site: { name, url, tagline }, pages: Page[]): string
//  - first line is "# " + site.name
//  - a blockquote line "> " + site.tagline appears somewhere
//  - a "## Pages" section: per page a markdown link [title](url) where
//    url = absoluteUrl(site.url, page.path) = (site.url with one trailing
//    slash trimmed) + page.path; when description is non-empty the bullet
//    ends with ": " + description
//  - a "## Markdown endpoints" section listing (trimmed site.url) + page.mdEndpoint
//  - output ends with exactly one trailing newline

// Build the absolute URL exactly as the spec describes, without calling any
// other unit under test.
function absUrl(siteUrl: string, path: string): string {
  return siteUrl.replace(/\/$/, '') + path;
}

interface Page {
  slug: string;
  path: string;
  mdEndpoint: string;
  title: string;
  description: string;
  updated: string;
}

function page(overrides: Partial<Page> & { slug: string }): Page {
  const slug = overrides.slug;
  return {
    title: slug,
    description: '',
    updated: '2026-01-01',
    ...overrides,
    slug,
    path: slug === 'index' ? '/' : `/${slug}`,
    mdEndpoint: `/${slug}.md`,
  };
}

const site = {
  name: 'Acme Docs',
  url: 'https://acme.example.com',
  tagline: 'Everything you need to ship.',
};

const pages: Page[] = [
  page({ slug: 'index', path: '/', title: 'Home', description: 'The landing page.' }),
  page({ slug: 'guide', path: '/guide', title: 'Guide', description: 'How to use it.' }),
  page({ slug: 'api', path: '/api', title: 'API Reference', description: '' }),
];

describe('buildLlmsTxt', () => {
  it('returns a string', () => {
    expect(typeof buildLlmsTxt(site, pages)).toBe('string');
  });

  it('uses "# " + site.name as the very first line', () => {
    const out = buildLlmsTxt(site, pages);
    const firstLine = out.split('\n', 1)[0];
    expect(firstLine).toBe('# ' + site.name);
  });

  it('includes a blockquote line with the tagline', () => {
    const out = buildLlmsTxt(site, pages);
    const lines = out.split('\n');
    expect(lines).toContain('> ' + site.tagline);
  });

  it('has a "## Pages" section header', () => {
    const out = buildLlmsTxt(site, pages);
    expect(out.split('\n')).toContain('## Pages');
  });

  it('has a "## Markdown endpoints" section header', () => {
    const out = buildLlmsTxt(site, pages);
    expect(out.split('\n')).toContain('## Markdown endpoints');
  });

  it('renders a markdown link [title](absoluteUrl) for every page', () => {
    const out = buildLlmsTxt(site, pages);
    for (const p of pages) {
      const link = `[${p.title}](${absUrl(site.url, p.path)})`;
      expect(out).toContain(link);
    }
  });

  it('ends the bullet with ": " + description when the description is non-empty', () => {
    const out = buildLlmsTxt(site, pages);
    const lines = out.split('\n');
    for (const p of pages.filter((x) => x.description !== '')) {
      const link = `[${p.title}](${absUrl(site.url, p.path)})`;
      const bullet = lines.find((l) => l.includes(link));
      expect(bullet, `expected a line containing ${link}`).toBeDefined();
      expect(bullet!.endsWith(': ' + p.description)).toBe(true);
    }
  });

  it('does not append a description suffix when the description is empty', () => {
    const out = buildLlmsTxt(site, pages);
    const lines = out.split('\n');
    const empty = pages.find((p) => p.description === '')!;
    const link = `[${empty.title}](${absUrl(site.url, empty.path)})`;
    const bullet = lines.find((l) => l.includes(link));
    expect(bullet).toBeDefined();
    // No trailing ": ..." for an empty description; the line should end at the link.
    expect(bullet!.endsWith(')')).toBe(true);
  });

  it('lists absoluteUrl(site.url, page.mdEndpoint) for every page', () => {
    const out = buildLlmsTxt(site, pages);
    // Only look after the Markdown endpoints header to confirm the section lists them.
    const idx = out.indexOf('## Markdown endpoints');
    expect(idx).toBeGreaterThanOrEqual(0);
    const section = out.slice(idx);
    for (const p of pages) {
      expect(section).toContain(absUrl(site.url, p.mdEndpoint));
    }
  });

  it('preserves the given page order in the Pages section', () => {
    const out = buildLlmsTxt(site, pages);
    const idx = out.indexOf('## Pages');
    const section = out.slice(idx);
    const positions = pages.map((p) => section.indexOf(`[${p.title}](`));
    for (const pos of positions) expect(pos).toBeGreaterThanOrEqual(0);
    const sorted = [...positions].sort((a, b) => a - b);
    expect(positions).toEqual(sorted);
  });

  it('trims exactly one trailing slash from site.url when building absolute URLs', () => {
    const siteWithSlash = { ...site, url: 'https://acme.example.com/' };
    const out = buildLlmsTxt(siteWithSlash, pages);
    for (const p of pages) {
      // absUrl trims the trailing slash, so no double slash should appear.
      const url = absUrl(siteWithSlash.url, p.path);
      expect(url.startsWith('https://acme.example.com')).toBe(true);
      expect(url.includes('.com//')).toBe(false);
      expect(out).toContain(url);
    }
  });

  it('ends with exactly one trailing newline', () => {
    const out = buildLlmsTxt(site, pages);
    expect(out.endsWith('\n')).toBe(true);
    expect(out.endsWith('\n\n')).toBe(false);
  });

  it('every page title and path appears in the output', () => {
    const out = buildLlmsTxt(site, pages);
    for (const p of pages) {
      expect(out).toContain(p.title);
      expect(out).toContain(p.path);
    }
  });

  it('does not throw for an empty pages array and still ends with one newline', () => {
    let out = '';
    expect(() => {
      out = buildLlmsTxt(site, []);
    }).not.toThrow();
    expect(typeof out).toBe('string');
    expect(out.split('\n', 1)[0]).toBe('# ' + site.name);
    expect(out.endsWith('\n')).toBe(true);
    expect(out.endsWith('\n\n')).toBe(false);
  });
});
