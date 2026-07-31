// Pure checks for the agent-readability validator. No filesystem: every function is a
// deterministic transform of text inputs, so they can be tested black-box. The IO wrapper
// (scripts/check-agent-readability.mjs) reads the site files and composes these.

/**
 * Is `url` a resource reference to a host that is not in `allowedHosts`?
 * Relative refs and data:/blob: URIs are always internal (false). Protocol-relative
 * (`//host/..`) and absolute http(s) URLs are external unless their host is allowed.
 * @param {string} url
 * @param {string[]} allowedHosts
 * @returns {boolean}
 */
export function isExternalRef(url, allowedHosts) {
  const u = String(url).trim();
  if (!u || /^(data:|blob:|#)/i.test(u)) return false;
  let host;
  if (u.startsWith("//")) host = u.slice(2).split(/[/?#]/)[0];
  else if (/^https?:\/\//i.test(u)) host = u.replace(/^https?:\/\//i, "").split(/[/?#]/)[0];
  else return false; // relative
  host = host.toLowerCase();
  return !allowedHosts.map((h) => h.toLowerCase()).includes(host);
}

/**
 * Collect off-host, resource-loading references in a chunk of HTML or CSS. Looks at
 * `src`/`srcset` on media and script tags, loading `<link>` rels (stylesheet, preload,
 * prefetch, icon, manifest, ...), and CSS `url()` / `@import`. Hyperlinks (`<a href>`),
 * `rel="canonical"` / `alternate` / `preconnect` links, and same-origin refs are ignored.
 * Returns the offending URLs, de-duplicated in first-seen order.
 * @param {string} text
 * @param {string[]} allowedHosts
 * @returns {string[]}
 */
export function findExternalRefs(text, allowedHosts) {
  const s = String(text);
  const out = [];
  const add = (u) => {
    const v = (u || "").trim();
    if (v && isExternalRef(v, allowedHosts) && !out.includes(v)) out.push(v);
  };
  const LOADING_REL = /^(stylesheet|preload|prefetch|prerender|icon|shortcut icon|apple-touch-icon|manifest)$/i;

  // src="..." on media / script tags
  for (const m of s.matchAll(/<(?:script|img|source|iframe|audio|video|track|embed)\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    add(m[1] ?? m[2] ?? m[3]);
  }
  // srcset="url1 1x, url2 2x"
  for (const m of s.matchAll(/<(?:img|source)\b[^>]*?\ssrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    for (const part of (m[1] ?? m[2] ?? "").split(",")) add(part.trim().split(/\s+/)[0]);
  }
  // <link rel=<loading> href=...> (attributes in any order)
  const attr = (tag, name) => {
    const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
    return m ? (m[1] ?? m[2] ?? m[3]) : "";
  };
  for (const m of s.matchAll(/<link\b[^>]*>/gi)) {
    if (LOADING_REL.test(attr(m[0], "rel").trim())) add(attr(m[0], "href"));
  }
  // CSS url(...)
  for (const m of s.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"]+))\s*\)/gi)) {
    add(m[1] ?? m[2] ?? m[3]);
  }
  // CSS @import "..." (without url())
  for (const m of s.matchAll(/@import\s+(?:"([^"]*)"|'([^']*)')/gi)) {
    add(m[1] ?? m[2]);
  }
  return out;
}

/**
 * Extract the canonical URLs an llms.txt file references: markdown link targets `](URL)`
 * and bare list-item URLs (`- URL`). Returns http(s) URLs, de-duplicated in order.
 * @param {string} llmsTxt
 * @returns {string[]}
 */
export function parseLlmsUrls(llmsTxt) {
  const s = String(llmsTxt);
  const out = [];
  const add = (u) => { if (u && !out.includes(u)) out.push(u); };
  for (const m of s.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)) add(m[1]);
  for (const m of s.matchAll(/^\s*[-*]\s+(https?:\/\/\S+?)\s*$/gm)) add(m[1]);
  return out;
}

/**
 * Report which expected strings are absent from `text` (plain substring search). Used to
 * confirm every canonical page URL is present in a sitemap. Returns the missing entries.
 * @param {string} text
 * @param {string[]} expected
 * @returns {string[]}
 */
export function missingRefs(text, expected) {
  const s = String(text);
  return expected.filter((e) => !s.includes(e));
}

/**
 * Does an HTML document declare the agent-readability head signals?
 * @param {string} html
 * @returns {{ canonical: boolean, lastUpdated: boolean }}
 */
export function checkHead(html) {
  const s = String(html);
  return {
    canonical: /<link\b[^>]*\brel\s*=\s*["']?canonical\b["']?[^>]*>/i.test(s),
    lastUpdated: /<meta\b[^>]*\bname\s*=\s*["']?last_updated\b["']?[^>]*>/i.test(s),
  };
}

/**
 * Does robots.txt point to a sitemap (a `Sitemap:` directive)?
 * @param {string} robotsTxt
 * @returns {boolean}
 */
export function robotsHasSitemap(robotsTxt) {
  return /^\s*sitemap\s*:\s*\S+/im.test(String(robotsTxt));
}
