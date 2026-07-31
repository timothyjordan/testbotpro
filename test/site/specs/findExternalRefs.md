# findExternalRefs

> Collect off-host, resource-loading references in a chunk of HTML or CSS.

Signature: `findExternalRefs(text: string, allowedHosts: string[]): string[]`

## Should
- Return the resource URLs in `text` that are off-host (those for which `isExternalRef`
  would be `true` against `allowedHosts`), de-duplicated in first-seen order.
- Treat these as resource contexts: a `src` attribute on `<script>`, `<img>`, `<source>`,
  `<iframe>`, `<audio>`, `<video>`, `<track>`, `<embed>`; every URL in a `srcset`; an `href`
  on a `<link>` whose `rel` is a loading kind (`stylesheet`, `preload`, `prefetch`,
  `prerender`, `icon`, `shortcut icon`, `apple-touch-icon`, `manifest`); a CSS `url(...)`;
  and a CSS `@import "..."`.
- Ignore non-loading references: `<a href>` hyperlinks, `<link>` whose rel is `canonical`,
  `alternate`, `preconnect`, or `dns-prefetch`, and any relative or same-origin URL.
- Accept double-quoted, single-quoted, or unquoted attribute values, and attributes in any
  order within a tag.

## Acceptance criteria
- Returns an array of strings with no duplicate entries.
- Returns `[]` when there are no off-host resources; does not throw.
