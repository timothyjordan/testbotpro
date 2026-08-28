# buildLlmsTxt

> Render llms.txt from the site metadata and its pages.

Signature: `buildLlmsTxt(site: { name, url, tagline }, pages: Page[]): string`

## Should
- The first line is `"# " + site.name`.
- Somewhere in the output there is a blockquote line `"> " + site.tagline`.
- There is a `## Pages` section. For each page, in the order given, it contains a markdown
  link whose text is the page `title` and whose target is `absoluteUrl(site.url, page.path)`
  i.e. the site origin (trailing slash trimmed) followed by the page path. When the page
  `description` is non-empty, the bullet ends with `": " + description`.
- There is a `## Markdown endpoints` section listing `absoluteUrl(site.url, page.mdEndpoint)`
  for each page.
- The output ends with a single trailing newline.

## Acceptance criteria
- Returns a string.
- Every page's title and path appears in the output.
- Does not throw for ordinary inputs (including an empty pages array).
