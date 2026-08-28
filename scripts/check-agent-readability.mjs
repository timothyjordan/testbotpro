#!/usr/bin/env node
// Agent-readability check for the site. Verifies that the humans-get-the-page,
// agents-get-the-source-of-truth contract holds, and fails loudly (exit 1) otherwise.
//
//   node scripts/check-agent-readability.mjs
//
// Checks, per TJ-1280:
//  - every HTML page declares a canonical link and a last_updated signal
//  - every HTML page has a matching .md source-of-truth counterpart
//  - llms.txt is present and every URL / .md endpoint it lists resolves to a file
//  - sitemap.md and sitemap.xml list every canonical page; robots.txt points to a sitemap
//  - the generated artifacts are in sync with the markdown sources
//  - no off-host blocking resources in the HTML or CSS (CSP- and agent-safe)

import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, dirname, relative, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  findExternalRefs,
  parseLlmsUrls,
  missingRefs,
  checkHead,
  robotsHasSitemap,
} from "./site/agentReadableCheck.mjs";

const SITE_ORIGIN = "https://testbotpro.dev";
const SITE_HOST = "testbotpro.dev";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE_DIR = join(ROOT, "site");

const problems = [];
const fail = (msg) => problems.push(msg);
const read = (p) => readFileSync(p, "utf8");

// site-relative POSIX paths that exist ("/index.html", "/assets/logo.svg", ...)
function listFiles(dir) {
  const out = new Set();
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const abs = join(d, name);
      if (statSync(abs).isDirectory()) walk(abs);
      else out.add("/" + relative(SITE_DIR, abs).split("\\").join("/"));
    }
  };
  walk(dir);
  return out;
}

function pageUrl(htmlRel) {
  const base = basename(htmlRel, ".html");
  return base === "index" ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}/${base}`;
}

function main() {
  if (!existsSync(SITE_DIR)) {
    console.error(`No site directory at ${SITE_DIR}`);
    process.exit(1);
  }
  const files = listFiles(SITE_DIR);
  const htmlPages = [...files].filter((f) => f.endsWith(".html"));
  if (htmlPages.length === 0) fail("no HTML pages found in site/");

  // 1. per-page head signals + .md counterpart + no external refs
  for (const page of htmlPages) {
    const html = read(join(SITE_DIR, page));
    const head = checkHead(html);
    if (!head.canonical) fail(`${page}: missing <link rel="canonical">`);
    if (!head.lastUpdated) fail(`${page}: missing <meta name="last_updated">`);
    const md = page.replace(/\.html$/, ".md");
    if (!files.has(md)) fail(`${page}: no markdown counterpart (${md})`);
    const ext = findExternalRefs(html, [SITE_HOST]);
    if (ext.length) fail(`${page}: off-host resource(s): ${ext.join(", ")}`);
  }

  // 2. CSS must not pull off-host resources either
  for (const css of [...files].filter((f) => f.endsWith(".css"))) {
    const ext = findExternalRefs(read(join(SITE_DIR, css)), [SITE_HOST]);
    if (ext.length) fail(`${css}: off-host resource(s): ${ext.join(", ")}`);
  }

  // 3. llms.txt present and every referenced URL resolves to a file
  if (!files.has("/llms.txt")) {
    fail("missing llms.txt");
  } else {
    for (const u of parseLlmsUrls(read(join(SITE_DIR, "llms.txt")))) {
      if (!u.startsWith(SITE_ORIGIN)) { fail(`llms.txt: off-site URL ${u}`); continue; }
      let path = u.slice(SITE_ORIGIN.length) || "/";
      if (path === "/") path = "/index.html";
      // A clean URL (e.g. /getting-started) resolves to the .html file Cloudflare Pages serves.
      if (!files.has(path) && !files.has(path + ".html")) fail(`llms.txt: ${u} does not resolve (${path})`);
    }
  }

  // 4. sitemaps list every page; robots points to a sitemap
  const pageUrls = htmlPages.map(pageUrl);
  for (const name of ["/sitemap.md", "/sitemap.xml"]) {
    if (!files.has(name)) { fail(`missing ${name}`); continue; }
    const miss = missingRefs(read(join(SITE_DIR, name.slice(1))), pageUrls);
    if (miss.length) fail(`${name}: does not list ${miss.join(", ")}`);
  }
  if (!files.has("/robots.txt")) fail("missing robots.txt");
  else if (!robotsHasSitemap(read(join(SITE_DIR, "robots.txt")))) fail("robots.txt: no Sitemap: directive");

  // 5. generated artifacts in sync with the markdown sources
  const gen = spawnSync(process.execPath, [join(ROOT, "scripts/site/build-agent-readable.mjs"), "--check"], {
    encoding: "utf8",
  });
  if (gen.status !== 0) fail(`agent-readable artifacts out of sync: ${(gen.stderr || gen.stdout || "").trim()}`);

  if (problems.length) {
    console.error(`Agent-readability check failed (${problems.length}):`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(`Agent-readability check passed (${htmlPages.length} page(s)).`);
}

main();
