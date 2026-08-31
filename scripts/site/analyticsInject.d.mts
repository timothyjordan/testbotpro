// Type contract for the pure analytics-injection helpers. Runtime in analyticsInject.mjs.

/** True if `id` is a plausible GA4 measurement id (e.g. `G-XXXXXXX`). */
export function isValidGaId(id: string): boolean;

/** The `<head>` block loading gtag via Partytown, or "" for an invalid id. */
export function analyticsBlock(gaId: string, snippetJs: string): string;

/** Insert `block` before </head> (idempotent; unchanged if already present or no </head>). */
export function injectHead(html: string, block: string): string;

/** A CSP relaxed to allow GA4 via Partytown (Google hosts, inline scripts, blob worker). */
export function relaxCsp(csp: string): string;
