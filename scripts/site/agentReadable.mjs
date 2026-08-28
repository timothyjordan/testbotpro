// Pure builders for the site's agent-readable artifacts (llms.txt, sitemap.md,
// sitemap.xml). No filesystem, no clock: every function is a deterministic pure
// transform of its inputs, so the same markdown sources always produce byte-identical
// output. The IO wrapper lives in build-agent-readable.mjs.

/**
 * Parse a leading YAML-ish front-matter block delimited by `---` lines. Only simple
 * `key: value` pairs are supported (the value is everything after the first `: `).
 * Returns the parsed data and the remaining body. If there is no front matter, data is
 * empty and body is the input unchanged. CRLF and trailing whitespace are tolerated.
 * @param {string} md
 * @returns {{ data: Record<string,string>, body: string }}
 */
export function parseFrontMatter(md) {
  const text = String(md).replace(/\r\n/g, "\n");
  // The `\n?` before the closing fence lets an empty block (`---\n---\n`) match too.
  const m = /^---\n([\s\S]*?)\n?---[ \t]*\n?/.exec(text);
  if (!m) return { data: Object.create(null), body: text };
  // Null-prototype object so keys like `__proto__`, `constructor`, and `prototype` are
  // stored as ordinary own properties instead of mutating the prototype chain.
  const data = Object.create(null);
  for (const line of m[1].split("\n")) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    if (key) data[key] = value;
  }
  return { data, body: text.slice(m[0].length) };
}

/**
 * Derive a page descriptor from a markdown source file. `slug` is the filename without
 * `.md` (e.g. "index"). Title/description/updated come from front matter, with the title
 * falling back to the first `# ` heading in the body.
 * @param {string} slug
 * @param {string} md
 * @returns {{ slug:string, path:string, mdEndpoint:string, title:string, description:string, updated:string }}
 */
export function pageFromMarkdown(slug, md) {
  const { data, body } = parseFrontMatter(md);
  const heading = (/^#\s+(.+)$/m.exec(body) || [])[1];
  const title = (data.title || heading || slug).trim();
  return {
    slug,
    path: slug === "index" ? "/" : `/${slug}`,
    mdEndpoint: `/${slug}.md`,
    title,
    description: (data.description || "").trim(),
    updated: (data.updated || "").trim(),
  };
}

/**
 * Build the ordered page list from a set of markdown sources. `sources` is an array of
 * `{ slug, content }`. "index" always sorts first; the rest are alphabetical by slug, so
 * the output is stable regardless of input order.
 * @param {Array<{slug:string, content:string}>} sources
 */
export function collectPages(sources) {
  return [...sources]
    .map((s) => pageFromMarkdown(s.slug, s.content))
    .sort((a, b) => {
      if (a.slug === "index") return b.slug === "index" ? 0 : -1;
      if (b.slug === "index") return 1;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
}

/** Join a site origin and an absolute path into a full URL (single slash between). */
export function absoluteUrl(siteUrl, path) {
  return `${String(siteUrl).replace(/\/+$/, "")}${path}`;
}

/** Collapse trailing newlines to exactly one, so output ends with a single "\n". */
function oneTrailingNewline(s) {
  return s.replace(/\n*$/, "") + "\n";
}

function xmlEscape(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * llms.txt per the emerging convention: an H1 site name, a blockquote summary, then a
 * Pages section linking each canonical page, and a section listing the markdown endpoints.
 * @param {{name:string, url:string, tagline:string}} site
 * @param {ReturnType<typeof collectPages>} pages
 */
export function buildLlmsTxt(site, pages) {
  const lines = [`# ${site.name}`, "", `> ${site.tagline}`, "", "## Pages", ""];
  for (const p of pages) {
    const url = absoluteUrl(site.url, p.path);
    lines.push(p.description ? `- [${p.title}](${url}): ${p.description}` : `- [${p.title}](${url})`);
  }
  lines.push("", "## Markdown endpoints", "");
  for (const p of pages) {
    lines.push(`- ${absoluteUrl(site.url, p.mdEndpoint)}`);
  }
  return oneTrailingNewline(lines.join("\n"));
}

/**
 * Human/agent-facing sitemap in markdown: every canonical page linked, its markdown
 * endpoint noted, and its last-updated date when known.
 * @param {{name:string, url:string}} site
 * @param {ReturnType<typeof collectPages>} pages
 */
export function buildSitemapMd(site, pages) {
  const lines = [`# Sitemap`, "", `All pages on ${site.url}.`, ""];
  for (const p of pages) {
    const url = absoluteUrl(site.url, p.path);
    const md = absoluteUrl(site.url, p.mdEndpoint);
    const when = p.updated ? `, updated ${p.updated}` : "";
    lines.push(`- [${p.title}](${url}) ([markdown](${md}))${when}`);
  }
  return oneTrailingNewline(lines.join("\n"));
}

/**
 * XML sitemap listing the canonical (HTML) page URLs with lastmod when known.
 * @param {{url:string}} site
 * @param {ReturnType<typeof collectPages>} pages
 */
export function buildSitemapXml(site, pages) {
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'];
  for (const p of pages) {
    lines.push("  <url>");
    lines.push(`    <loc>${xmlEscape(absoluteUrl(site.url, p.path))}</loc>`);
    if (p.updated) lines.push(`    <lastmod>${xmlEscape(p.updated)}</lastmod>`);
    lines.push("  </url>");
  }
  lines.push("</urlset>");
  return oneTrailingNewline(lines.join("\n"));
}
