# Design

The testbotpro visual system: **cassette-futurism × outrun × synthwave**, derived from the
draft logo (`site/assets/logo-draft.png`). Committed dark, saturated, neon. This file is
the source of truth for color, type, motion, and components; `site/styles.css` is its
machine form (CSS custom properties). Human-facing summary lives in `site/BRAND.md`.

## Color

Strategy: **Drenched.** The surface *is* the night. Neon carries meaning and emphasis;
neutrals are all tints of the same deep indigo, never gray. Authored in OKLCH.

### Core tokens (see `site/styles.css` for the canonical values)

| Role | Token | OKLCH | Hex (approx) | Use |
|---|---|---|---|---|
| Void bg | `--bg` | `oklch(0.16 0.055 288)` | `#120a26` | Page background, the deep-space top |
| Horizon bg | `--bg-horizon` | `oklch(0.22 0.11 300)` | `#26113f` | Lower gradient toward the sunset |
| Surface | `--surface` | `oklch(0.23 0.08 290)` | `#1c1440` | Panels, code blocks |
| Surface raised | `--surface-2` | `oklch(0.28 0.09 292)` | `#271a52` | Hover, raised chrome |
| Hairline | `--line` | `oklch(0.42 0.10 292)` | `#4a3a7a` | 1px borders, grid lines |
| Ink | `--ink` | `oklch(0.96 0.02 285)` | `#eef0ff` | Body text (≥13:1 on `--bg`) |
| Ink muted | `--ink-muted` | `oklch(0.80 0.04 288)` | `#c2bce0` | Secondary text (≥7:1 on `--bg`) |
| Magenta (primary neon) | `--magenta` | `oklch(0.66 0.28 356)` | `#ff2e9a` | Primary accent, "TEST/PRO", CTAs |
| Cyan (secondary neon) | `--cyan` | `oklch(0.84 0.14 205)` | `#37e8ff` | Secondary accent, "BOT", links, grid |
| Violet (connective) | `--violet` | `oklch(0.62 0.20 300)` | `#9a5cf6` | Gradjuates magenta↔cyan, glows |
| Sunset warm | `--sun-warm` | `oklch(0.80 0.15 55)` | `#ffab5c` | Sun/emblem gradient only |
| Sunset hot | `--sun-hot` | `oklch(0.68 0.24 5)` | `#ff5b7e` | Sun/emblem gradient only |

### Rules
- **Magenta and cyan are the two voices.** Magenta = testbotpro / action / the adversary.
  Cyan = information / links / the grid. Violet bridges them. The sunset gradient
  (`--sun-warm`→`--sun-hot`) is reserved for the emblem/hero sun, never for text.
- **Neon glow is decoration, not legibility.** Glow via `box-shadow` / `filter: drop-shadow`,
  never `text-shadow` blur so heavy the letterform blurs. Text passes contrast on its own.
- **No gray.** Every neutral is a tint of hue ~288. "Muted" = lower-chroma indigo, not gray.
- Never encode pass/fail in magenta/cyan alone; pair with a label or glyph.

## Typography

Chosen against the reflex-reject list (no Orbitron, no Inter/DM/Space families). Three
families on real contrast axes:

- **Display / wordmark: "Chakra Petch"** (700/600). Angular, mechanical, slightly retro-CRT;
  reads as cassette-hardware without tipping into sci-fi cosplay. Used for h1–h3, the
  wordmark, and short labels. Letter-spacing `-0.01em` to `0.02em` depending on size;
  never below `-0.04em`.
- **Body: "Hanken Grotesk"** (400/500/600). Clean humanist grotesk, warm enough to offset
  the machine display, neutral enough to stay legible at length. Body copy, UI text.
- **Mono: "JetBrains Mono"** (400/500). Code blocks, CLI commands, findings output. Mono is
  *earned* here (it's a dev tool showing real commands), not costume.

Scale: fluid `clamp()`, ratio ≥1.25. Hero h1 ceiling ≤6rem. Light-on-dark: line-height
+0.05–0.1 vs a light theme. `text-wrap: balance` on h1–h3, `pretty` on prose. Body length
65–75ch.

**Self-hosting:** the site is CSP-strict and offline-safe (Cloudflare Pages + agent-
readability check forbids off-host resources), so all three families ship as self-hosted
`woff2` under `site/assets/fonts/` with `font-display: swap`. No Google Fonts `<link>`.
(Wired in the website PR; PR1 defines the stack + fallbacks.)

## Motion

Purposeful, synthwave-flavored, all reduced-motion-guarded:
- **Hero grid**: a slow perspective grid drift (transform only). Static at rest for reduced
  motion.
- **Neon pulse**: CTA / emblem glow breathes subtly via `box-shadow` (≤ 6% opacity swing).
- **Scanline**: a faint moving CRT scanline overlay at very low opacity; off for reduced
  motion.
- **Entrance**: one orchestrated hero load (wordmark draw-in + sun rise), staggered; each
  section reveal fits its content, never a uniform fade-on-scroll. Content visible by
  default; reveals enhance, never gate.
- Easing: ease-out-quart/expo. No bounce, no elastic. `@media (prefers-reduced-motion:
  reduce)` collapses every animation to a crossfade or static state.

## Components

- **Emblem/logo**: SVG shield + horizon sun + grid + visor slit (`site/assets/logo.svg`),
  plus the "TEST BOT PRO" wordmark. The draft raster (`logo-draft.png`) is reference/hero
  art only.
- **CTA button**: magenta fill on dark, cyan focus ring, neon `box-shadow` glow on hover.
  Min 44px touch target. Visible `:focus-visible`.
- **Code / CLI block**: `--surface`, mono, cyan prompt glyph, a chrome top-bar with the
  cassette dots; copy button. Real commands only.
- **Findings/quote block**: a "caught bug" card showing a real example, magenta label +
  mono repro. Not a generic testimonial card.
- **Chrome frame / bezel**: the cassette-futurism outer frame (corner bolts, tick marks) as
  an optional section wrapper, used sparingly for the hero, not around every block.

## Layout

- Long single-page scroll, deliberate pacing, one dominant idea per fold. Hero is drenched
  and image-led (emblem + grid + sun); later sections calm toward mono/detail.
- Fluid `clamp()` spacing; vary rhythm (generous section gaps, tight groups).
- Grid for 2D, flex for 1D. Breakpoint-free card rows via
  `repeat(auto-fit, minmax(280px, 1fr))` only where cards are truly the right affordance.
- Semantic z-index scale (`--z-grid` < `--z-content` < `--z-nav` < `--z-modal` <
  `--z-toast`), no magic 9999.

## Accessibility

AA contrast verified per-surface; reduced-motion complete; no color-only meaning; focus
always visible; the neon page has a clean markdown twin for agents and screen-reader-simple
consumption. Dark-committed but fully legible without a light fallback.
