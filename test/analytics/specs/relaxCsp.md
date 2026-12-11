# relaxCsp

> Relax a Content-Security-Policy so vanilla GA4 loaded via same-origin `/analytics.js` works without `'unsafe-inline'`, `'unsafe-eval'`, or web workers.

Signature: `relaxCsp(csp: string): string`

## Should
- Return a CSP string in which each of these directives contains at least the listed sources:
  - `script-src`: `'self'` and `https://www.googletagmanager.com`
  - `connect-src`: `'self'`, `https://*.google-analytics.com`, `https://*.analytics.google.com`, `https://analytics.google.com`, and `https://*.googletagmanager.com`
  - `img-src`: `'self'`, `https://*.google-analytics.com`, and `https://*.googletagmanager.com`
- Preserve directives and sources already present in the input.
- Add a directive if it is absent.
- Not duplicate a source that is already present in a directive.

## Must not
- Add `'unsafe-inline'` or `'unsafe-eval'` to `script-src` when not already present in the input.
- Add a `worker-src` directive or `blob:` source when not already present in the input.

## Acceptance criteria
- Returns a string; running it on an already-relaxed CSP does not add duplicate sources (idempotent per directive); does not throw.
