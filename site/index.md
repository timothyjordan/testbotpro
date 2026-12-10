---
title: Test Bot Pro: adversarial testing agent
description: Your coding agent is cheating to write tests that pass, not tests that matter. testbotpro runs a separate, spec-only pass through a clean subagent that never sees your implementation, so a failing test actually means a bug. Alpha, Apache-2.0, free with no key.
updated: 2026-12-10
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
discard. The **clean subagent** is the structural barrier that keeps the pass honest.

Four steps, three of them deterministic. Inside a coding agent, the model you already pay
for fills the tests through a clean subagent, so there is no key and no account.

1. **Plan**: validate your spec and build black-box generation requests from intent. No key.
2. **Generate**: one clean subagent per request writes tests without reading the code.
3. **Judge**: run the tests against the real code, reproduce, triage, emit findings.
4. **Report**: confidence composes; only reproduced spec-violations can block a CI gate.

## Modes

One spec-only stance, aimed at different surfaces:

- **adversarial**: example-based tests probing what the code should and should not do.
- **property**: seeded property and metamorphic tests (fast-check) that can't encode behavior.
- **e2e-http**: authorization and negative invariants against a running app.
- **e2e-browser**: UI-observable Playwright tests.
- **e2e-cli**: command-line behavior, exit codes, and output contracts.
- **benchmark --mutation**: mutation score on labeled variants ([Stryker](https://stryker-mutator.io/), with a built-in fallback).

## Proof

Pinned run on the 13-unit `ts-mini` corpus, provider `anthropic`, model
`claude-opus-4-8`, measured 2026-06-11. Generation never sees the implementation.

| mode | bug-catch rate | spec-fidelity |
|------|----------------|---------------|
| adversarial | 100% | 99% |
| property | 100% | 99% |
| baseline (write-and-keep-passing) | 0% | 62% |

Example caught in the wild (radash `trim`, spec-violation, confidence 0.85): the docs say
"like the builtin trim function", but the default only strips spaces, not tabs or newlines,
and the maintained suite never tested it.

## Install

The local tool is free and needs no API key or account. A key is required only for the
headless CI path, never for the in-agent flow.

```bash
npx testbotpro install      # install the agent skill via npx skills
npx testbotpro -g install   # global CLI (npm i -g) + global skill
npx testbotpro --help
```

Installs into Claude Code, Cursor, GitHub Copilot, Gemini CLI, Codex, and more. Full flow
in Getting started (https://testbotpro.dev/getting-started). How the barrier is built,
enforced, and measured, plus the honest gaps, in How it works
(https://testbotpro.dev/how-it-works).

## What it works on

Unit and property modes generate tests for TypeScript or JavaScript: a JSDoc-typed `.js`
file works as well as a `.ts` one, and an untyped file still works with a thinner signature.
The end-to-end modes (`e2e-http`, `e2e-cli`, `e2e-browser`) do not care what your app is
written in, because the app is started by a command you supply and driven over HTTP, the
command line, or a browser. Running the generated tests needs Node 22 or newer, whatever the
subject is written in. See both starting paths in
[Getting started](https://testbotpro.dev/getting-started#works-on).

## For agents

This page ships a machine-readable source of truth:

- `/index.md`: this document
- `/llms.txt`: canonical URLs and markdown endpoints
- `/sitemap.md` and `/sitemap.xml`: full page listing
