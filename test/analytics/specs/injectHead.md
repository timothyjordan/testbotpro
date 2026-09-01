# injectHead

> Insert an HTML block immediately before `</head>`.

Signature: `injectHead(html: string, block: string): string`

## Should
- Return `html` unchanged if `block` is empty, OR if `html` already contains
  `<!-- analytics:start -->`, OR if `html` has no `</head>`.
- Otherwise return `html` with `block` inserted immediately before the first `</head>`
  (the block appears before the closing head tag).

## Acceptance criteria
- Returns a string.
- Idempotent: injecting a block that starts with `<!-- analytics:start -->` twice yields the
  same result as injecting it once (the block appears at most once).
- Does not throw.
