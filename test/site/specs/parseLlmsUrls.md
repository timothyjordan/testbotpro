# parseLlmsUrls

> Extract the canonical URLs an llms.txt references.

Signature: `parseLlmsUrls(llmsTxt: string): string[]`

## Should
- Return the `http://` / `https://` URLs referenced in the text as either a markdown link
  target of the form `](URL)`, or a bare list item of the form `- URL` or `* URL` at the
  start of a line.
- De-duplicate, preserving first-seen order.
- Include only URLs that begin with `http://` or `https://`.

## Acceptance criteria
- Returns an array of strings with no duplicates; does not throw.
- A link target and a bare list URL are both captured.
