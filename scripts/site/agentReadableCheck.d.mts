// Type contract for the pure agent-readability checks. Runtime in agentReadableCheck.mjs.

/** True if `url` is a resource ref to a host not in `allowedHosts` (relative/data: are internal). */
export function isExternalRef(url: string, allowedHosts: string[]): boolean;

/** Off-host resource references (script/img/source/link-loading/css url()/@import) in HTML or CSS text. */
export function findExternalRefs(text: string, allowedHosts: string[]): string[];

/** Canonical URLs referenced by an llms.txt (markdown link targets and bare list URLs). */
export function parseLlmsUrls(llmsTxt: string): string[];

/** Which of `expected` are absent from `text` (substring search). */
export function missingRefs(text: string, expected: string[]): string[];

/** Whether an HTML doc declares the head signals agents rely on. */
export function checkHead(html: string): { canonical: boolean; lastUpdated: boolean };

/** Whether robots.txt has a `Sitemap:` directive. */
export function robotsHasSitemap(robotsTxt: string): boolean;
