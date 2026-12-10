# analyticsScript

> Build the contents of the generated `/analytics.js` file that loads GA4 (`gtag.js`) when browser privacy signals allow it.

Signature: `analyticsScript(gaId: string): string`

## Should
- Return `""` when `gaId` is not a valid GA id (same rule as `isValidGaId`: a non-empty string of length at most 40 whose characters are all in `[A-Za-z0-9_-]`).
- For a valid `gaId`, return valid JavaScript that, when executed in a browser environment (`window`, `navigator`, `document`):
  - Exits early without initializing `window.dataLayer`, setting `window.gtag`, or appending any script element if `navigator.doNotTrack === '1'`, `window.doNotTrack === '1'`, or `navigator.globalPrivacyControl === true`.
  - Otherwise initializes `window.dataLayer` (preserving any existing entries), defines `window.gtag`, queues `gtag('js', new Date())` and `gtag('config', '<gaId>')` into `window.dataLayer`, and appends an async `<script>` element with `src` set to `https://www.googletagmanager.com/gtag/js?id=<gaId>` to `document.head` (falling back to `document.documentElement` if `document.head` is absent).

## Must not
- Reference Partytown (`partytown`).
- Append any script element or push to `window.dataLayer` when DNT or GPC is set.

## Acceptance criteria
- Returns a string; empty for invalid ids, syntactically valid JavaScript for valid ids; does not throw.
