# analyticsBlock

> Build the `<head>` block that loads gtag through Partytown.

Signature: `analyticsBlock(gaId: string, snippetJs: string): string`

## Should
- Return `""` when `gaId` is not a valid GA id (same rule as isValidGaId).
- For a valid `gaId`, return an HTML string that:
  - starts with the marker `<!-- analytics:start -->` and ends with `<!-- analytics:end -->`,
  - contains a `window.partytown` config script,
  - includes the provided `snippetJs` inside a `<script>` tag,
  - includes a `<script type="text/partytown" ... src="...gtag/js?id=<gaId>">`, i.e. the src
    contains the `gaId`,
  - includes a `gtag('config', '<gaId>')` call referencing the `gaId`.

## Acceptance criteria
- Returns a string; empty for invalid ids, non-empty for valid ids; does not throw.
