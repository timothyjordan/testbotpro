// Pure helpers for injecting GA4-via-Partytown into the static site at build time.
// No I/O and no dependency on the partytown package, so they can be tested black-box.
// The IO wrapper (inject-analytics.mjs) supplies the partytown loader snippet and writes
// the files. Injection only happens at deploy time when PUBLIC_GA_ID is set, so the
// committed source stays clean and agent-readable.

const GA_ID_RE = /^[A-Za-z0-9_-]+$/;
const START = "<!-- analytics:start -->";
const END = "<!-- analytics:end -->";

/** A GA4 measurement id is a short token like `G-XXXXXXX`; reject anything else. */
export function isValidGaId(id) {
  return typeof id === "string" && id.length > 0 && id.length <= 40 && GA_ID_RE.test(id);
}

/**
 * Build the `<head>` block that loads gtag through Partytown: the config, the partytown
 * loader snippet, and the two `text/partytown` gtag scripts. Returns "" for an invalid id.
 * @param {string} gaId
 * @param {string} snippetJs  the partytown loader snippet (from partytownSnippet())
 */
export function analyticsBlock(gaId, snippetJs) {
  if (!isValidGaId(gaId)) return "";
  return [
    START,
    "<script>",
    "if (!(navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl === true)) {",
    "window.partytown = { forward: ['dataLayer.push'] };",
    snippetJs,
    "}",
    "</script>",
    `<script type="text/partytown" async src="https://www.googletagmanager.com/gtag/js?id=${gaId}"></script>`,
    '<script type="text/partytown">',
    "window.dataLayer = window.dataLayer || [];",
    "function gtag(){dataLayer.push(arguments);}",
    "gtag('js', new Date());",
    `gtag('config', '${gaId}');`,
    "</script>",
    END,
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
 * Relax a Content-Security-Policy so GA4 via Partytown works: allow the Google script and
 * beacon hosts, inline scripts for the partytown loader, and a blob web worker. Each source
 * is added only if missing, so it is safe to run more than once.
 * @param {string} csp  the value of the Content-Security-Policy header
 */
export function relaxCsp(csp) {
  const additions = {
    "script-src": ["'unsafe-inline'", "https://www.googletagmanager.com"],
    "connect-src": ["'self'", "https://www.google-analytics.com", "https://www.googletagmanager.com"],
    "img-src": ["https://www.google-analytics.com"],
    "worker-src": ["'self'", "blob:"],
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
    let dir = dirs.find((d) => d.name === name);
    if (!dir) {
      dir = { name, values: [] };
      dirs.push(dir);
    }
    for (const v of values) if (!dir.values.includes(v)) dir.values.push(v);
  }
  return dirs.map((d) => [d.name, ...d.values].join(" ")).join("; ");
}
