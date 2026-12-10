// Pure helpers for injecting vanilla GA4 into the static site at build time.
// No I/O and no third-party dependencies, so they can be tested black-box.
// The IO wrapper (inject-analytics.mjs) writes site/analytics.js, injects the
// deferred script tag into each HTML page, and relaxes site/_headers. Injection
// only happens at deploy time when PUBLIC_GA_ID is set, so the committed source
// stays clean and agent-readable.

const GA_ID_RE = /^[A-Za-z0-9_-]+$/;
const START = "<!-- analytics:start -->";
const END = "<!-- analytics:end -->";

/** A GA4 measurement id is a short token like `G-XXXXXXX`; reject anything else. */
export function isValidGaId(id) {
  return typeof id === "string" && id.length > 0 && id.length <= 40 && GA_ID_RE.test(id);
}

/**
 * Build the `<head>` block that loads our generated same-origin analytics loader
 * (`/analytics.js`) with `defer`. Returns "" for an invalid id.
 * @param {string} gaId
 */
export function analyticsBlock(gaId) {
  if (!isValidGaId(gaId)) return "";
  return [START, '<script src="/analytics.js" defer></script>', END].join("\n");
}

/**
 * Build the contents of the generated `/analytics.js` file that loads GA4 (`gtag.js`)
 * unless browser privacy signals (DNT or GPC) are enabled. Returns "" for an invalid id.
 * @param {string} gaId
 */
export function analyticsScript(gaId) {
  if (!isValidGaId(gaId)) return "";
  return [
    "(function () {",
    "  var dnt =",
    "    (typeof navigator !== 'undefined' &&",
    "      (navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true)) ||",
    "    window.doNotTrack === '1';",
    "  if (dnt) return;",
    "  window.dataLayer = window.dataLayer || [];",
    "  function gtag() {",
    "    window.dataLayer.push(arguments);",
    "  }",
    "  window.gtag = gtag;",
    "  gtag('js', new Date());",
    `  gtag('config', '${gaId}');`,
    "  var s = document.createElement('script');",
    "  s.async = true;",
    `  s.src = 'https://www.googletagmanager.com/gtag/js?id=${gaId}';`,
    "  (document.head || document.documentElement).appendChild(s);",
    "})();",
    "",
  ].join("\n");
}

/**
 * Insert `block` just before </head>. Idempotent: if the analytics markers are already
 * present, or `block` is empty, or there is no </head>, the html is returned unchanged.
 * @param {string} html
 * @param {string} block
 */
export function injectHead(html, block) {
  if (!block || html.includes(START)) return html;
  const i = html.indexOf("</head>");
  if (i === -1) return html;
  return html.slice(0, i) + block + html.slice(i);
}

/**
 * Relax a Content-Security-Policy so vanilla GA4 (loaded via same-origin `/analytics.js`)
 * works without `'unsafe-inline'`, `'unsafe-eval'`, or web workers: allow Google Tag
 * scripts and GA4 collection endpoints (including regional subdomains). Each source is
 * added only if missing, so it is safe to run more than once.
 * @param {string} csp  the value of the Content-Security-Policy header
 */
export function relaxCsp(csp) {
  const additions = {
    "script-src": ["'self'", "https://www.googletagmanager.com"],
    "connect-src": [
      "'self'",
      "https://*.google-analytics.com",
      "https://*.analytics.google.com",
      "https://analytics.google.com",
      "https://*.googletagmanager.com",
    ],
    "img-src": [
      "'self'",
      "https://*.google-analytics.com",
      "https://*.googletagmanager.com",
    ],
  };
  const dirs = csp
    .split(";")
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const parts = d.split(/\s+/);
      return { name: parts[0], values: parts.slice(1) };
    });
  for (const [name, values] of Object.entries(additions)) {
    let dir = dirs.find((d) => d.name.toLowerCase() === name);
    if (!dir) {
      dir = { name, values: [] };
      dirs.push(dir);
    }
    for (const v of values) if (!dir.values.includes(v)) dir.values.push(v);
  }
  return dirs.map((d) => [d.name, ...d.values].join(" ")).join("; ");
}
