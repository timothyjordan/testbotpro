---
title: Test Bot Pro: adversarial testing agent
description: Your coding agent is cheating to write tests that pass, not tests that matter. testbotpro runs a separate, spec-only pass through a clean subagent that never sees your implementation, so a failing test actually means a bug. Alpha, Apache-2.0, free with no key.
updated: 2026-12-11
---

# Test Bot Pro

**Adversarial testing agent.** Your coding agent is cheating to write tests that pass, not
tests that matter. testbotpro runs a separate, spec-only pass through a clean subagent
that never sees your implementation, so a failing test actually means a bug.

- Status: **alpha**
- License: Apache-2.0
- Requires: Node >= 22
- npm: https://www.npmjs.com/package/testbotpro
- Source: https://github.com/timothyjordan/testbotpro

## The problem

Most LLM test generators write tests against the implementation and keep only the ones
that pass. That turns the author's behavior, bugs included, into the oracle. A [2024 study](https://arxiv.org/abs/2412.14137)
found such filtered tools caught **0%** of injected bugs while validating 60 to 68% of
them into the suite as "correct."

## How it's different

The oracle comes from the spec, never from the code under test. The test-writer works
black-box: it sees public signatures, types, and a normalized spec, never the
implementation bodies. A test that *fails* is the interesting signal, not garbage to
discard. The **clean subagent** is the structural barrier that keeps the pass honest. It
starts with an empty context holding only the spec and public signatures, never the
implementation.

Four steps, three of them deterministic. Inside a coding agent, the model you already pay
for fills the tests through a clean subagent, so there is no key and no account.

1. **Plan**: validate your spec and build black-box generation requests from intent. No key.
2. **Generate**: one clean subagent per request writes tests without reading the code.
3. **Judge**: run the tests against the real code, reproduce, triage, emit findings.
4. **Report**: confidence composes; only reproduced spec-violations can block a CI gate.

## Six ways to test from a spec

Every mode writes from the same spec-only stance, aimed at a different surface:

- **adversarial**: example-based tests probing what the code should and should not do.
- **property**: seeded property and metamorphic tests (fast-check) that can't encode behavior.
- **e2e-http**: authorization and negative invariants against a running app.
- **e2e-browser**: UI-observable Playwright tests.
- **e2e-cli**: command-line behavior, exit codes, and output contracts.
- **benchmark --mutation**: mutation score on labeled variants ([Stryker](https://stryker-mutator.io/), with a built-in fallback).

## Proof

Pinned run on the 13-unit `ts-mini` corpus, provider `anthropic`, model
`claude-opus-4-8`, measured 2026-06-11. Spec-only modes never see the implementation.

| mode | bug-catch rate | spec-fidelity | Stryker mutation score |
|------|----------------|---------------|------------------------|
| adversarial | 100% (13/13) | 99% | 95% |
| property | 100% (13/13) | 99% | 88% |
| keep-passing control (code only, no spec) | 0% (0/13) | 62% | 96% (from correct code) |

The keep-passing control reads only `buggy.ts` (without a spec) and keeps tests that pass,
modeling automated coverage generators from the 2024 study rather than a coding agent
working from a spec. By construction it catches 0/13 bugs and drops to 62% spec-fidelity
because 38% of its assertions bake the bugs in.

### Per-unit breakdown (13 units + Stryker mutation scores)

Each cell shows bug-catching tests / total tests · spec-fidelity on the correct code.

| unit | adversarial | property | keep-passing control | Stryker mutants (adversarial) |
|------|-------------|----------|----------------------|-------------------------------|
| `capitalize` | 4/22 caught · 96% | 4/9 caught · 100% | 0/9 · 67% | 7/7 (100%) |
| `chunk` | 9/19 caught · 100% | 6/10 caught · 100% | 0/9 · 78% | 13/14 (93%) |
| `clamp` | 7/20 caught · 100% | 4/11 caught · 100% | 0/7 · 86% | 7/9 (78%) |
| `gcd` | 14/16 caught · 100% | 10/16 caught · 100% | 0/7 · 14% | 5/5 (100%) |
| `isLeapYear` | 6/21 caught · 100% | 2/7 caught · 100% | 0/5 · 80% | 15/15 (100%) |
| `isPowerOfTwo` | 2/33 caught · 97% | 2/11 caught · 82% | 0/5 · 80% | 13/13 (100%) |
| `median` | 4/18 caught · 100% | 2/11 caught · 100% | 0/7 · 71% | 16/17 (94%) |
| `mod` | 26/75 caught · 100% | 5/11 caught · 100% | 0/6 · 67% | 4/4 (100%) |
| `range` | 9/13 caught · 100% | 5/10 caught · 100% | 0/5 · 20% | 6/6 (100%) |
| `slugify` | 6/16 caught · 100% | 3/11 caught · 100% | 0/9 · 67% | 8/11 (73%) |
| `truncate` | 7/14 caught · 100% | 3/7 caught · 100% | 0/7 · 43% | 8/8 (100%) |
| `uniq` | 5/18 caught · 100% | 4/10 caught · 100% | 0/8 · 63% | 7/7 (100%) |
| `wordCount` | 4/17 caught · 100% | 6/13 caught · 100% | 0/8 · 75% | 8/8 (100%) |
| **Total / mean (13)** | **13/13 (100%) · 99%** | **13/13 (100%) · 99%** | **0/13 (0%) · 62%** | **117/124 (95% mean)** |

- Corpus: https://github.com/timothyjordan/testbotpro/tree/main/benchmark/corpus/ts-mini
- Full leaderboard & methodology: https://github.com/timothyjordan/testbotpro#leaderboard
- How the benchmark works: https://testbotpro.dev/how-it-works#proof
- Reproduce: `npx testbotpro benchmark --corpus ts-mini`

## Install

The local tool is free and needs no API key or account. An API key is required only when
calling a model provider directly (`run`, `generate`, `classify` without `--list`, and
`benchmark`), never for the in-agent flow.

```bash
npx testbotpro@latest install      # install the agent skill via npx skills
npx testbotpro@latest -g install   # global CLI (npm i -g) + global skill
npx testbotpro --help
```

Installs into Claude Code, Antigravity, Cursor, Codex, GitHub Copilot, Gemini CLI, and
more. Full flow in Getting started (https://testbotpro.dev/getting-started). How the
barrier is built, enforced, and measured, plus the honest gaps, in How it works
(https://testbotpro.dev/how-it-works).

## What it works on

Unit and property modes generate tests for TypeScript or JavaScript: a JSDoc-typed `.js`
file works as well as a `.ts` one, and an untyped file still works with a thinner signature.
The end-to-end modes (`e2e-http`, `e2e-cli`, `e2e-browser`) do not care what your app is
written in, because the app is started by a command you supply and driven over HTTP, the
command line, or a browser. Running the generated tests needs Node 22 or newer, whatever the
subject is written in. See supported languages and modes in
[Getting started](https://testbotpro.dev/getting-started#works-on).

## For agents

- `/llms.txt`: canonical URLs and markdown endpoints
- `/sitemap.md`: full page listing
