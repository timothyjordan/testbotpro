#!/usr/bin/env node
// Build-time analytics injection for the static site, run by Cloudflare Workers Builds.
// When PUBLIC_GA_ID is set it injects GA4-via-Partytown into every page and relaxes the
// deployed CSP for the Google hosts; when it is unset it is a no-op. The committed source
// is never modified in the repo (the injection happens in the build workspace), so the
// checked-in site stays clean and agent-readable.
//
//   PUBLIC_GA_ID=G-XXXXXXX node scripts/site/inject-analytics.mjs
//
// Cloudflare setup: set PUBLIC_GA_ID as a build environment variable and set the Workers
// Builds "build command" to `node scripts/site/inject-analytics.mjs`.

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { partytownSnippet } from "@builder.io/partytown/integration";
import { copyLibFiles } from "@builder.io/partytown/utils";
import { analyticsBlock, injectHead, relaxCsp, isValidGaId } from "./analyticsInject.mjs";

const SITE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "site");

async function main() {
  const gaId = (process.env.PUBLIC_GA_ID ?? "").trim();
  if (!gaId) {
    console.log("PUBLIC_GA_ID not set: analytics injection skipped (site stays clean).");
    return;
  }
  if (!isValidGaId(gaId)) {
    console.error(`PUBLIC_GA_ID "${gaId}" is not a valid GA measurement id; skipping.`);
    process.exit(1);
  }

  const block = analyticsBlock(gaId, partytownSnippet());

  // Inject into every HTML page.
  const pages = readdirSync(SITE_DIR).filter((f) => f.endsWith(".html"));
  let injected = 0;
  for (const page of pages) {
    const path = join(SITE_DIR, page);
    const html = readFileSync(path, "utf8");
    const out = injectHead(html, block);
    if (out !== html) {
      writeFileSync(path, out);
      injected++;
    }
  }

  // Copy the Partytown library so /~partytown/ is served from our own origin.
  await copyLibFiles(join(SITE_DIR, "~partytown"));

  // Relax the deployed CSP so gtag (via Partytown) can load and beacon.
  const headersPath = join(SITE_DIR, "_headers");
  const headers = readFileSync(headersPath, "utf8");
  const relaxed = headers.replace(
    /Content-Security-Policy:\s*(.+)/,
    (_m, csp) => `Content-Security-Policy: ${relaxCsp(csp)}`,
  );
  writeFileSync(headersPath, relaxed);

  console.log(`Injected GA4 (${gaId}) via Partytown into ${injected} page(s); CSP relaxed; lib copied.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
