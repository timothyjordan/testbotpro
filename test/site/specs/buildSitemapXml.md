# buildSitemapXml

> Render the XML sitemap of canonical page URLs.

Signature: `buildSitemapXml(site: { url }, pages: Page[]): string`

## Should
- Starts with the XML declaration `<?xml version="1.0" encoding="UTF-8"?>` and contains a
  `<urlset>` element carrying the namespace `http://www.sitemaps.org/schemas/sitemap/0.9`.
- Contains exactly one `<url>` element per page, in order, whose `<loc>` is
  `absoluteUrl(site.url, page.path)`.
- A page's `<url>` includes a `<lastmod>` element equal to the page `updated` only when
  `updated` is non-empty; when `updated` is empty there is no `<lastmod>` for that page.
- XML-escapes the characters `&`, `<`, `>`, and `"` inside `<loc>` (so a `&` becomes
  `&amp;`), keeping the output well-formed.
- Ends with a single trailing newline.

## Acceptance criteria
- Returns a well-formed XML string (parses without error).
- The number of `<loc>` elements equals the number of pages.
- Does not throw for ordinary inputs (including an empty pages array).
