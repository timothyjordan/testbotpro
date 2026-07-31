# robotsHasSitemap

> Does robots.txt point to a sitemap?

Signature: `robotsHasSitemap(robotsTxt: string): boolean`

## Should
- Return `true` iff some line contains a `Sitemap:` directive followed by a non-empty value
  (case-insensitive; leading whitespace before `Sitemap` allowed).
- Return `false` when there is no such directive (including a `Sitemap:` with no value).

## Acceptance criteria
- Returns a boolean; does not throw.
