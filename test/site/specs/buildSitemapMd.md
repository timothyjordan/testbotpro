# buildSitemapMd

> Render the human/agent-facing markdown sitemap.

Signature: `buildSitemapMd(site: { name, url }, pages: Page[]): string`

## Should
- Begins with a `# Sitemap` heading.
- For each page, in order, contains a bullet with a markdown link from the page `title` to
  `absoluteUrl(site.url, page.path)`, a link to the markdown endpoint
  `absoluteUrl(site.url, page.mdEndpoint)`, and, when `updated` is non-empty, the suffix
  `" — updated " + updated`.
- When a page's `updated` is empty, that bullet contains no "updated" suffix.
- Ends with a single trailing newline.

## Acceptance criteria
- Returns a string containing every page's title.
- Does not throw for ordinary inputs (including an empty pages array).
