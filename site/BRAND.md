# testbotpro brand

Cassette-futurism × outrun × synthwave. Committed dark, neon, precise. Full system in
[`../DESIGN.md`](../DESIGN.md); machine form in [`styles.css`](./styles.css).

## Name & voice
- **Name:** "Test Bot Pro" (display) / "testbotpro" (the npm package + CLI).
- **Subtitle:** "adversarial testing agent".
- **Voice:** a confident engineer who finds the bug your own tests missed, and enjoys it.
  Fun on the surface (chrome, sunsets, a flying DeLorean), exact underneath (real commands,
  real findings, real numbers).

## Logo
- `assets/logo.svg`: full horizontal lockup (emblem + wordmark + subtitle). Default.
- `assets/emblem-2.svg`: active mark only (shield + sunset + grid + visor). Used for the
  site favicon and navbar emblem.
- `assets/emblem.svg`: earlier mark-only variant.
- `assets/banner.svg`: wide horizontal banner used in `README.md`.
- `assets/og-banner.png`: `1200x630` PNG social card used for `og:image` and `twitter:image` previews.
- `assets/logo-draft.png`: the original AI draft. Reference and hero art only, not the
  primary mark.
- Clear space: keep at least the shield's half-width clear on all sides. Don't recolor the
  neon shield stroke, restretch, or place the mark on a light background (it lives on the
  night).

## Color
Two neon voices on a deep-indigo night. Never gray.

| | Hex | Role |
|---|---|---|
| Magenta | `#ff2e9a` | primary accent, testbotpro/action, "TEST"/"PRO", CTAs |
| Cyan | `#37e8ff` | links, info, the grid, "BOT" |
| Violet | `#9a5cf6` | bridges magenta↔cyan, glows |
| Sun | `#ffab5c` → `#ff5b7e` | emblem/hero sun gradient only, never text |
| Void bg | `#120a26` | page background |
| Ink | `#eef0ff` | body text |

Magenta = the adversary/action. Cyan = information. Glow (`box-shadow`) is decoration; text
always passes contrast on its own. Never carry pass/fail in color alone.

## Type
- **Display / wordmark:** Chakra Petch (700/600).
- **Body:** Hanken Grotesk (400/500/600).
- **Mono:** JetBrains Mono (400/500): CLI, code, findings. Mono is earned (a real dev
  tool), not costume.

Self-hosted woff2 only (CSP-strict, offline-safe). No font CDN.

## Motion
Purposeful and synthwave-flavored: hero grid drift, subtle neon pulse, faint CRT scanline,
one orchestrated hero entrance. Every animation has a `prefers-reduced-motion` fallback;
content is visible by default.

## Don'ts
- No SaaS-cream, no editorial-serif, no gray dev-tool minimalism, no Orbitron/Matrix costume.
- No gradient text, no side-stripe borders, no glassmorphism-by-default, no eyebrow kickers
  on every section (see the shared bans in the impeccable brand register).
- Don't let the neon obscure the substance: a visitor must always see what the tool does and
  how to run it.
