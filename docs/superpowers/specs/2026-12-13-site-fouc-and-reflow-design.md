# Fix Site FOUC/FOUT and Layout Reflow on Page Switches

**Issue:** TJ-2316
**Date:** 2026-12-13

## Problem

Switching between `/`, `/getting-started`, and `/how-it-works` on `testbotpro.dev` triggers a visible flash of unstyled/fallback styling and layout reflow on every navigation.

Measured on `https://testbotpro.dev` in headless Chromium:

- **Warm-cache page switches (80 ms RTT, desktop 1440x900):**
  - Switch to `/getting-started`: CLS `0.28870` (`.page-header__links` wraps onto 2 rows at 126 px, then collapses to 1 row at 58 px when fonts finish revalidating; `#quickstart` jumps up 53 px).
  - Switch to `/how-it-works`: CLS `0.03094` (`h1` collapses by a line, pulling `.page-header__lede`, `.page-header__links`, and `#why` up 76 px; `.nav__links` shifts right 45 px).
  - Switch to `/`: CLS `0.00071` (`.nav__links` shifts right 45 px; `.nav__alpha` shifts left 16 px).
- **Cold-cache Slow 4G loads:**
  - Desktop `/getting-started`: CLS `0.16216`; `/how-it-works`: `0.03244`; `/`: `0.01276`.
  - Mobile 390x844 `/getting-started`: `.cli__bar` pushes `.cli__body` and `.page-header__links` down 11 px when `main.js` injects `<button class="copy">`, then grows another 3 px when JetBrains Mono loads, followed by 31 px of vertical reflow when Hanken Grotesk swaps in.

## Root Causes

1. **No static-asset caching in `site/_headers`:** Cloudflare Workers Static Assets defaults to `Cache-Control: public, max-age=0, must-revalidate` for every file. Every page switch sends conditional 304 revalidation requests for all 3 stylesheets, `main.js`, `emblem-2.svg`, and all 4 `.woff2` font files. Because fonts are only discovered after CSS revalidates, a second network round-trip delays font application past first paint on every navigation.
2. **Un-preloaded fonts with `font-display: swap` and unmatched fallback metrics:** None of the 4 self-hosted `.woff2` files are preloaded in `<head>`, `font-display: swap` paints system fallback glyphs immediately (even for a brief cache/decode delay), and the fallback stack (`Bahnschrift`/`system-ui`/`DejaVu Sans`) has very different character widths and line-box heights from Chakra Petch, Hanken Grotesk, and JetBrains Mono.
3. **Unreserved `.cli__bar` height before deferred copy-button injection:** `site/main.js` (`defer`) appends `<button class="copy">` to every `.cli[data-copy] .cli__bar`. Bars without a `.terminal__title` (including the above-the-fold install boxes on `/` and `/getting-started`) start shorter than the button and expand when JS executes, then change height again when JetBrains Mono loads. Changing `"copy"` to `"copied"` also resizes the button.
4. **Deferred `html.js` toggling tabs and above-the-fold reveals post-paint:** `site/site.css` hides `.tabs__list` and shows all `.tabs__panel[hidden]` until `main.js` adds `html.js`, causing a post-paint collapse on `/getting-started` when JS executes after paint. Similarly, adding `html.js` before marking in-viewport `[data-reveal]` nodes as `.in` can flash above-the-fold elements (such as `#why` on `/how-it-works` or hero elements on `/`) invisible and back.
5. **Missing dark canvas hints and intrinsic image dimensions:** HTML pages lack `<meta name="color-scheme" content="dark">`, `<meta name="theme-color" content="#120a26">`, a minimal inline dark canvas style before external CSS parses, explicit `width`/`height` on `<img src="/assets/emblem-2.svg">`, and `scrollbar-gutter: stable` on `html`.

## Design

### 1. Explicit `Cache-Control` headers (`site/_headers`)
Add mutually exclusive `Cache-Control` rules while keeping HTML pages on default revalidation (`max-age=0, must-revalidate`) and keeping the strict CSP intact (`scripts/site/inject-analytics.mjs` continues to relax the single `Content-Security-Policy` header cleanly):

- `/assets/fonts/*.woff2`: `Cache-Control: public, max-age=31536000, immutable`
- `/assets/fonts/fonts.css`, `/styles.css`, `/site.css`, `/main.js`, `/scene.js`, `/analytics.js`: `Cache-Control: public, max-age=600, stale-while-revalidate=86400`
- `/assets/*.svg`, `/assets/*.webp`, `/assets/*.png`: `Cache-Control: public, max-age=86400, stale-while-revalidate=604800`

### 2. Font preloading, `font-display: fallback`, and metric-matched fallbacks (`site/assets/fonts/fonts.css`, `site/styles.css`, `site/*.html`)
- Preload the 4 self-hosted `.woff2` files in `<head>` of `index.html`, `getting-started.html`, and `how-it-works.html` with `rel="preload" as="font" type="font/woff2" crossorigin`.
- Switch `@font-face` rules in `site/assets/fonts/fonts.css` from `font-display: swap` to `font-display: fallback` (100 ms block period prevents fallback flashes on warm/fast loads while still falling back quickly on slow networks).
- Add metric-matched fallback `@font-face` blocks measured directly from the `.woff2` files against `Arial` / `Liberation Sans` and `Courier New` / `Liberation Mono`:
  - `"Chakra Petch Fallback"` (600 & 700, `size-adjust`, `ascent-override`, `descent-override`, `line-gap-override: 0%`)
  - `"Hanken Grotesk Fallback"` (400 & 600, `size-adjust`, `ascent-override`, `descent-override`, `line-gap-override: 0%`)
  - `"JetBrains Mono Fallback"` (400-500, `size-adjust`, `ascent-override`, `descent-override`, `line-gap-override: 0%`)
- Place these fallback families immediately after each primary webfont in `--font-display`, `--font-body`, and `--font-mono` in `site/styles.css`.

### 3. Dark canvas hints, explicit image dimensions, and scrollbar stability (`site/*.html`, `site/styles.css`)
- Add `<meta name="color-scheme" content="dark">`, `<meta name="theme-color" content="#120a26">`, and `<style>html{background:#120a26;color:#eef0ff}</style>` in `<head>` of all 3 HTML pages (permitted by existing `style-src 'self' 'unsafe-inline'`).
- Add `width="28" height="32"` to `<img src="/assets/emblem-2.svg">` in the navbar on all 3 HTML pages.
- Add `scrollbar-gutter: stable;` to `html` in `site/styles.css`.

### 4. Reserved `.cli__bar` geometry and copy-button stability (`site/styles.css`, `site/site.css`)
- Give `.cli__bar` a consistent `min-height: 3.1rem` and `padding: 0.55em 0.9em` so injecting `<button class="copy">` or loading JetBrains Mono never changes its height.
- Pin `.cli__bar .copy` with `line-height: 1.25`, `padding: 0.25em 0.6em`, `min-width: 5.5rem`, and `text-align: center` so toggling `"copy"` / `"copied"` never resizes or shifts the button.

### 5. Pre-paint scripting styles and zero-flash scroll reveals (`site/site.css`, `site/main.js`)
- Add `@media (scripting: enabled)` rules for `.tabs__list` (`display: flex`) and `html:not(.js) .tabs__panel[hidden]` (collapsed to zero height with a 2.5 s CSS `@keyframes` failsafe that expands all panels and collapses `.tabs__list` if `/main.js` fails to load or execute) alongside the `html.js` rules, so tabbed layout renders with zero reflow before first paint while staying readable both when JS is disabled and when `/main.js` is blocked.
- Apply `@media (scripting: enabled)` to the `.hero` entrance animation selectors so hero elements never flash visible before animating.
- In `site/main.js`, before adding `html.js` to `document.documentElement`, synchronously add `.in` to any `[data-reveal]`, `.pipe`, or `.bars` element whose top is already within the current viewport (wrapped defensively so non-DOM test stubs or layout errors never block `html.js`, copy buttons, or tabs), so above-the-fold sections never flash hidden and back.

## Acceptance Criteria

- Warm-cache page switches across `/`, `/getting-started`, and `/how-it-works` produce CLS `0` (0 layout shifts) and serve fonts, CSS, JS, and SVG/image assets from browser cache without network revalidation.
- Cold-cache Slow 4G loads on desktop (1440x900) and mobile (390x844) across `/`, `/getting-started`, and `/how-it-works` reduce CLS to `< 0.01` (target `0.000`) with zero `.cli__bar` height jump and zero tab collapse reflow.
- No-JS behavior stays intact: tabs expand all panels and `[data-reveal]` content renders visible without JS.
- Existing site contracts stay green: `pnpm check:agent-readability`, `pnpm site:agents:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:unit` (including `test/site-tabs.test.ts`, `test/site-social-meta.test.ts`, and `test/analytics/site-copy-tracking.test.ts`).
- Automated regression test verifies the anti-FOUC/reflow invariants (headers, preloads, fallback `@font-face` metrics, color-scheme/background hints, `<img>` dimensions, `.cli__bar` min-height, and `@media (scripting: enabled)` tab rules).
