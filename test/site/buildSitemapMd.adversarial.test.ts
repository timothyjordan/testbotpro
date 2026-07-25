import { describe, it, expect } from 'vitest';
import { buildSitemapMd } from '../../scripts/site/agentReadable.mjs';

// Black-box tests derived from the spec + facade only.
//
// Signature: buildSitemapMd(site: { name, url }, pages: Page[]): string
//
// Spec:
//  - Begins with a `# Sitemap` heading.
//  - For each page, in order, a bullet with a markdown link from `title` to
//    absoluteUrl(site.url, page.path), a link to absoluteUrl(site.url, page.mdEndpoint),
//    and, when `updated` is non-empty, the suffix `" — updated " + updated`.
//  - When a page's `updated` is empty, that bullet contains no "updated" suffix.
//  - Ends with a single trailing newline.

type Page = {
  slug: string;
  path: string;
  mdEndpoint: string;
  title: string;
  description: string;
  updated: string;
};

// Build the absolute URL ourselves: site.url trimmed of trailing slash + path.
function absUrl(siteUrl: string, path: string): string {
  return siteUrl.replace(/\/+$/, '') + path;
}

function mkPage(over: Partial<Page> = {}): Page {
  return {
    slug: 'index',
    path: '/',
    mdEndpoint: '/index.md',
    title: 'Home',
    description: '',
    updated: '',
    ...over,
  };
}

describe('buildSitemapMd', () => {
  it('begins with a `# Sitemap` heading', () => {
    const site = { name: 'Acme', url: 'https://acme.example' };
    const out = buildSitemapMd(site, [mkPage()]);
    expect(out.startsWith('# Sitemap')).toBe(true);
  });

  it('ends with exactly one trailing newline', () => {
    const site = { name: 'Acme', url: 'https://acme.example' };
    const out = buildSitemapMd(site, [mkPage({ updated: '2026-01-01' })]);
    expect(out.endsWith('\n')).toBe(true);
    expect(out.endsWith('\n\n')).toBe(false);
  });

  it('empty-pages array does not throw and still starts/ends per spec', () => {
    const site = { name: 'Acme', url: 'https://acme.example' };
    let out = '';
    expect(() => {
      out = buildSitemapMd(site, []);
    }).not.toThrow();
    expect(out.startsWith('# Sitemap')).toBe(true);
    expect(out.endsWith('\n')).toBe(true);
    expect(out.endsWith('\n\n')).toBe(false);
  });

  it('contains a markdown link from title to the absolute canonical URL', () => {
    const site = { name: 'Acme', url: 'https://acme.example' };
    const page = mkPage({
      slug: 'about',
      path: '/about',
      mdEndpoint: '/about.md',
      title: 'About Us',
      updated: '',
    });
    const out = buildSitemapMd(site, [page]);
    const canonical = absUrl(site.url, page.path);
    expect(out).toContain(`[${page.title}](${canonical})`);
  });

  it('contains a markdown link to the absolute markdown endpoint URL', () => {
    const site = { name: 'Acme', url: 'https://acme.example' };
    const page = mkPage({
      slug: 'about',
      path: '/about',
      mdEndpoint: '/about.md',
      title: 'About Us',
      updated: '',
    });
    const out = buildSitemapMd(site, [page]);
    const mdUrl = absUrl(site.url, page.mdEndpoint);
    expect(out).toContain(`(${mdUrl})`);
  });

  it('appends the `" — updated " + updated` suffix when updated is non-empty', () => {
    const site = { name: 'Acme', url: 'https://acme.example' };
    const page = mkPage({
      slug: 'about',
      path: '/about',
      mdEndpoint: '/about.md',
      title: 'About Us',
      updated: '2026-03-14',
    });
    const out = buildSitemapMd(site, [page]);
    expect(out).toContain(' — updated 2026-03-14');
  });

  it('a page with updated: "" produces no "updated" suffix on its line', () => {
    const site = { name: 'Acme', url: 'https://acme.example' };
    const page = mkPage({
      slug: 'about',
      path: '/about',
      mdEndpoint: '/about.md',
      title: 'About Us',
      updated: '',
    });
    const out = buildSitemapMd(site, [page]);
    // Locate the bullet line for this page and assert it has no "updated" text.
    const line = out
      .split('\n')
      .find((l) => l.includes(`[${page.title}]`));
    expect(line).toBeDefined();
    expect(line!).not.toContain('updated');
  });

  it('trims a trailing slash on site.url before joining paths', () => {
    const site = { name: 'Acme', url: 'https://acme.example/' };
    const page = mkPage({
      slug: 'about',
      path: '/about',
      mdEndpoint: '/about.md',
      title: 'About Us',
      updated: '',
    });
    const out = buildSitemapMd(site, [page]);
    expect(out).toContain('[About Us](https://acme.example/about)');
    // No doubled slash after the origin.
    expect(out).not.toContain('https://acme.example//about');
  });

  it('renders each page in the given order', () => {
    const site = { name: 'Acme', url: 'https://acme.example' };
    const pages: Page[] = [
      mkPage({ slug: 'index', path: '/', mdEndpoint: '/index.md', title: 'Home' }),
      mkPage({ slug: 'about', path: '/about', mdEndpoint: '/about.md', title: 'About' }),
      mkPage({ slug: 'blog', path: '/blog', mdEndpoint: '/blog.md', title: 'Blog' }),
    ];
    const out = buildSitemapMd(site, pages);
    const iHome = out.indexOf('[Home]');
    const iAbout = out.indexOf('[About]');
    const iBlog = out.indexOf('[Blog]');
    expect(iHome).toBeGreaterThanOrEqual(0);
    expect(iAbout).toBeGreaterThan(iHome);
    expect(iBlog).toBeGreaterThan(iAbout);
  });

  it('includes every page title in the output', () => {
    const site = { name: 'Acme', url: 'https://acme.example' };
    const pages: Page[] = [
      mkPage({ slug: 'index', path: '/', mdEndpoint: '/index.md', title: 'Home Page' }),
      mkPage({ slug: 'a', path: '/a', mdEndpoint: '/a.md', title: 'Alpha' }),
      mkPage({ slug: 'b', path: '/b', mdEndpoint: '/b.md', title: 'Beta', updated: '2025-12-01' }),
    ];
    const out = buildSitemapMd(site, pages);
    for (const p of pages) {
      expect(out).toContain(p.title);
    }
  });

  it('mixes updated and non-updated pages independently', () => {
    const site = { name: 'Acme', url: 'https://acme.example' };
    const withUpd = mkPage({
      slug: 'a', path: '/a', mdEndpoint: '/a.md', title: 'Alpha', updated: '2025-11-02',
    });
    const noUpd = mkPage({
      slug: 'b', path: '/b', mdEndpoint: '/b.md', title: 'Beta', updated: '',
    });
    const out = buildSitemapMd(site, [withUpd, noUpd]);
    const lines = out.split('\n');
    const lineA = lines.find((l) => l.includes('[Alpha]'));
    const lineB = lines.find((l) => l.includes('[Beta]'));
    expect(lineA).toBeDefined();
    expect(lineB).toBeDefined();
    expect(lineA!).toContain(' — updated 2025-11-02');
    expect(lineB!).not.toContain('updated');
  });
});
