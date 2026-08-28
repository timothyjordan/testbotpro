#!/usr/bin/env node
// Generate the site's agent-readable artifacts (llms.txt, sitemap.md, sitemap.xml) from
// the markdown page sources under site/, so they can never drift from the content.
//
//   node scripts/site/build-agent-readable.mjs           # write the artifacts
//   node scripts/site/build-agent-readable.mjs --check    # verify they are in sync (CI)
//
// A "page source" is any *.md in site/ that carries a front-matter `title:`. Generated
// outputs (sitemap.md) and non-page docs (BRAND.md) have no front matter and are ignored.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseFrontMatter,
  collectPages,
  buildLlmsTxt,
  buildSitemapMd,
  buildSitemapXml,
} from "./agentReadable.mjs";

const SITE = {
  name: "testbotpro",
  url: "https://testbotpro.dev",
  tagline: "Adversarial testing agent. The oracle comes from the spec, never the code under test.",
};

const SITE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "site");

function readSources() {
  return readdirSync(SITE_DIR)
    .filter((f) => f.endsWith(".md"))
    .map((f) => ({ slug: f.slice(0, -3), content: readFileSync(join(SITE_DIR, f), "utf8") }))
    .filter((s) => parseFrontMatter(s.content).data.title);
}

function main() {
  const check = process.argv.includes("--check");
  const pages = collectPages(readSources());
  if (pages.length === 0) {
    console.error("No page sources found (markdown files with a front-matter title:) in " + SITE_DIR);
    process.exit(1);
  }

  const artifacts = {
    "llms.txt": buildLlmsTxt(SITE, pages),
    "sitemap.md": buildSitemapMd(SITE, pages),
    "sitemap.xml": buildSitemapXml(SITE, pages),
  };

  const drift = [];
  for (const [name, content] of Object.entries(artifacts)) {
    const target = join(SITE_DIR, name);
    let current = null;
    try {
      current = readFileSync(target, "utf8");
    } catch {
      /* missing */
    }
    if (current === content) continue;
    drift.push(name);
    if (!check) writeFileSync(target, content);
  }

  if (check) {
    if (drift.length) {
      console.error(`Agent-readable artifacts are out of date: ${drift.join(", ")}`);
      console.error("Run: node scripts/site/build-agent-readable.mjs");
      process.exit(1);
    }
    console.log(`Agent-readable artifacts are in sync (${pages.length} page(s)).`);
    return;
  }

  console.log(
    drift.length
      ? `Wrote ${drift.join(", ")} for ${pages.length} page(s).`
      : `Already up to date (${pages.length} page(s)).`,
  );
}

main();
