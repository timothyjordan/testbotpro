# Product

## Register

brand

## Users

Developers and AI-agent builders who ship JavaScript/TypeScript. They already use a
coding agent (Claude Code, Cursor, Copilot, Codex, Gemini CLI, and others) that writes
code *and* writes the tests for that code in the same pass, so the tests inherit the
implementation's blind spots. They arrive at the site skeptical ("another test
generator?") and leave deciding whether to run `npx testbotpro install`. Their context is
a terminal and a repo, not a marketing funnel.

## Product Purpose

testbotpro is an adversarial test-generation CLI. It runs a separate, spec-only,
black-box pass that authors unit, property, and E2E tests from the *intended* contract,
never from the implementation body, so the oracle can't be contaminated by the code under
test. A clean subagent is the structural barrier that keeps the pass honest. The site
exists to explain that idea fast, prove it's real (it's on npm, Apache-2.0, dogfooded),
and convert a skeptical developer into an install. Success is an install and a first run.

## Brand Personality

Retro-futurist, playful, and technically credible. Three words: **adversarial,
neon, precise.** The voice is a confident engineer who finds the bug your own tests
missed and enjoys it, without smugness. It leans into the cassette-futurism / outrun /
synthwave world (chrome, sunset grids, a flying DeLorean) as a deliberate wink, while the
substance stays exact: real commands, real findings, real numbers. Fun on the surface,
serious underneath.

## Anti-references

- **SaaS-cream / warm-neutral minimalism.** The beige landing page with one purple accent.
  This brand is the opposite: night, neon, committed color.
- **Editorial-typographic** (display-serif + italic + ruled columns). Wrong register.
- **Generic dev-tool dark mode** (near-black + gray + a single blue accent, Inter
  everywhere). We are dark, but saturated and specific, not gray.
- **Sci-fi costume clichés** (Orbitron everywhere, Matrix rain, glitch-for-glitch's-sake).
  The retro-futurism is styled, not cosplay.

## Design Principles

1. **Practice what you preach.** The site is precise, fast, and self-contained, the way a
   good test is. Every claim is concrete (a command, a finding, a number), never vapor.
2. **The wink and the work.** The synthwave styling earns attention; the substance keeps
   it. Never let the aesthetic obscure what the tool does or how to run it.
3. **Show the adversary.** Lead with the core insight (spec-only oracle, clean-subagent
   barrier) and, where possible, an actual caught-bug example, not adjectives.
4. **Agents are readers too.** Humans get the neon page; agents get a clean markdown
   source of truth. The design never fights machine-readability.
5. **Commit to the night.** Dark, saturated, and bold. Restraint here would read as
   invisible.

## Accessibility & Inclusion

- WCAG 2.1 AA: body text ≥4.5:1, large text ≥3:1. Neon on near-black is high-contrast by
  default; verify every text color against its actual surface, and never rely on a neon
  glow (blur) to carry legibility.
- Do not encode meaning in color alone (pass/fail, magenta/cyan) without a text or shape
  label.
- Full `prefers-reduced-motion` support: scanline flicker, grid parallax, and glow pulses
  all have a static/crossfade fallback. Content is visible by default, never gated on a
  reveal transition.
- Respect `prefers-color-scheme` only as far as the brand allows: the site is committed to
  dark; ensure it is fully legible and never depends on a light-mode override.
