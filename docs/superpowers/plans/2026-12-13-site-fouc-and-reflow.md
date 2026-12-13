# Implementation Plan: Fix Site FOUC/FOUT and Layout Reflow (TJ-2316)

**Spec:** `docs/superpowers/specs/2026-12-13-site-fouc-and-reflow-design.md`
**Branch:** `fix/site-fouc-and-reflow`

## Tasks

### Task 1: Add explicit static-asset `Cache-Control` rules in `site/_headers`
- Add mutually exclusive `Cache-Control` rules for `/assets/fonts/*.woff2` (`immutable`, 1 year, noting font updates require a new filename), CSS/JS files (`max-age=300, stale-while-revalidate=600`), and static images (`/assets/*.svg`, `/assets/*.webp`, `/assets/*.png`, `max-age=3600, stale-while-revalidate=86400`).
- Keep `/*` security headers and CSP untouched so `scripts/site/inject-analytics.mjs` continues to relax the CSP cleanly.
- Commit atomically.

### Task 2: Add metric-matched fallback fonts and `font-display: fallback` in `site/assets/fonts/fonts.css` and `site/styles.css`
- Switch `@font-face` rules in `site/assets/fonts/fonts.css` to `font-display: fallback`.
- Add `"Chakra Petch Fallback"`, `"Hanken Grotesk Fallback"`, and `"JetBrains Mono Fallback"` `@font-face` declarations with measured `size-adjust`, `ascent-override`, `descent-override`, and `line-gap-override: 0%` values against `local("Arial"), local("Liberation Sans")` and `local("Courier New"), local("Liberation Mono")`.
- Update `--font-display`, `--font-body`, and `--font-mono` in `site/styles.css` to place each matched fallback immediately after the webfont.
- Add `scrollbar-gutter: stable;` to `html` in `site/styles.css`.
- Commit atomically.

### Task 3: Preload fonts, set dark canvas hints, and add `<img>` dimensions across all site HTML pages
- Update `site/index.html`, `site/getting-started.html`, and `site/how-it-works.html`:
  - Add `<meta name="color-scheme" content="dark">`, `<meta name="theme-color" content="#120a26">`, and `<style>html{background:#120a26;color:#eef0ff}</style>`.
  - Add `<link rel="preload" as="font" type="font/woff2" crossorigin>` for all 4 self-hosted `.woff2` fonts.
  - Add `width="28" height="32"` to `<img src="/assets/emblem-2.svg">` in `<header class="nav">`.
- Commit atomically.

### Task 4: Reserve `.cli__bar` height, stabilize `.copy` width, and eliminate deferred `html.js` flashes
- Update `site/styles.css` and `site/site.css`:
  - Set `min-height: 3.1rem` and `padding: 0.55em 0.9em` on `.cli__bar`, and pin `.cli__bar .copy` (`line-height: 1.25; padding: 0.25em 0.6em; min-width: 5.5rem; text-align: center;`).
  - Keep `.tabs__list` and `.tabs__panel[hidden]` strictly gated on `html.js` so all four panels stay visible if JS is disabled or `/main.js` is blocked, and gate `.hero` entrance animations on `@media (prefers-reduced-motion: no-preference) and (scripting: enabled)`.
- Update `site/main.js`:
  - Before adding `html.js` to `document.documentElement`, synchronously add `.in` to any `[data-reveal], .pipe, .bars` elements already intersecting the initial viewport (wrapped defensively so non-DOM test stubs or errors never block tabs/copy setup).
- Commit atomically.

### Task 5: Verify with Playwright before/after measurements and add regression tests
- Run a local HTTP server honoring `site/_headers` and execute the Playwright CLS + network + paint measurement suite across:
  - Warm page switches (`/getting-started` <-> `/how-it-works` <-> `/`), verifying CLS = `0.00000` and disk/memory cache hits with zero 304 font/CSS revalidation.
  - Cold Slow 4G loads on desktop (1440x900) and mobile (390x844), verifying CLS `< 0.01` (target `0.000`) and zero `.cli__bar` height jump.
- Add unit tests in `test/site-render-stability.test.ts` verifying the spec invariants across all `site/*.html`, `site/_headers`, `site/assets/fonts/fonts.css`, `site/styles.css`, `site/site.css`, and `site/main.js`.
- Run `pnpm check:agent-readability`, `pnpm site:agents:check`, `pnpm lint`, `pnpm typecheck`, and `pnpm test:unit`.
- Commit atomically, push `fix/site-fouc-and-reflow`, open PR referencing `TJ-2316`, move `TJ-2316` to `In Review`, and verify CI + roborev.
