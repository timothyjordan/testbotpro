# collectPages

> Build the ordered page list from a set of markdown sources.

Signature: `collectPages(sources: { slug: string, content: string }[]): Page[]`

## Should
- Return exactly one `Page` per input source (length is preserved).
- Order the result so that a source whose slug is `"index"` comes first, and all other
  pages follow sorted by `slug` in ascending lexicographic order.
- Produce the same ordered output regardless of the order of the input array (stable for a
  given set of sources).

## Acceptance criteria
- Returns an array of the same length as the input.
- Does not mutate the input array (order of the caller's array is unchanged).
- Does not throw for ordinary inputs.
