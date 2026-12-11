// Type contract for the pure analytics-injection helpers. Runtime in analyticsInject.mjs.

/** True if `id` is a plausible GA4 measurement id (e.g. `G-XXXXXXX`). */
export function isValidGaId(id: string): boolean;

/** The `<head>` block loading `/analytics.js` with `defer`, or "" for an invalid id. */
export function analyticsBlock(gaId: string): string;

/** The generated `/analytics.js` loader script for GA4 (honoring DNT/GPC), or "" for an invalid id. */
export function analyticsScript(gaId: string): string;

/** Insert `block` before </head> (idempotent; unchanged if already present or no </head>). */
export function injectHead(html: string, block: string): string;

/** A CSP relaxed to allow vanilla GA4 via same-origin `/analytics.js` (no unsafe-inline or unsafe-eval). */
export function relaxCsp(csp: string): string;
