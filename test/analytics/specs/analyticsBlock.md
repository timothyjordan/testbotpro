# analyticsBlock

> Build the `<head>` block that loads our deferred same-origin analytics script.

Signature: `analyticsBlock(gaId: string): string`

## Should
- Return `""` when `gaId` is not a valid GA id (same rule as `isValidGaId`: a non-empty string of length at most 40 whose characters are all in `[A-Za-z0-9_-]`).
- For a valid `gaId`, return an HTML string that:
  - starts with the marker `<!-- analytics:start -->` and ends with `<!-- analytics:end -->`,
  - includes a deferred same-origin script tag loading `/analytics.js` (`<script src="/analytics.js" defer></script>`).

## Must not
- Include an inline `<script>` body (keeps CSP free of `'unsafe-inline'`).
- Reference Partytown (`partytown`) or external `https://` URLs in the HTML block.

## Acceptance criteria
- Returns a string; empty for invalid ids, non-empty for valid ids; does not throw.
