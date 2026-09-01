# relaxCsp

> Relax a Content-Security-Policy so GA4 via Partytown works.

Signature: `relaxCsp(csp: string): string`

## Should
- Return a CSP string in which each of these directives contains at least the listed sources:
  - `script-src`: `'unsafe-inline'` and `https://www.googletagmanager.com`
  - `connect-src`: `'self'`, `https://www.google-analytics.com`, `https://www.googletagmanager.com`
  - `img-src`: `https://www.google-analytics.com`
  - `worker-src`: `'self'` and `blob:`
- Preserve directives and sources already present in the input.
- Add a directive if it is absent.
- Not duplicate a source that is already present in a directive.

## Acceptance criteria
- Returns a string; running it on an already-relaxed CSP does not add duplicate sources
  (idempotent per directive); does not throw.
