# checkHead

> Does an HTML document declare the agent-readability head signals?

Signature: `checkHead(html: string): { canonical: boolean, lastUpdated: boolean }`

## Should
- Return an object with boolean fields `canonical` and `lastUpdated`.
- `canonical` is `true` iff the HTML contains a `<link>` tag whose `rel` is `canonical`
  (surrounding quotes optional, case-insensitive).
- `lastUpdated` is `true` iff the HTML contains a `<meta>` tag whose `name` is
  `last_updated` (surrounding quotes optional, case-insensitive).

## Acceptance criteria
- Returns an object with exactly two boolean properties; does not throw.
- HTML lacking either tag yields `false` for that field.
