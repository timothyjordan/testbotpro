---
name: testbotpro
description: Use when you want a separate, independent pass to write unit tests that catch bugs the original author or planner missed, derived from the spec rather than the implementation. Triggers include "adversarially test this", "find the bugs my tests miss", "write tests from a different perspective", guarding a diff or PR before merge, or running testbotpro.
---

# testbotpro: adversarial testing

## Core principle

The test oracle must never come from the code under test. The test writer works
black-box: it sees the public signatures, types, and a normalized spec, never the
implementation body. A test that fails is a candidate bug, not garbage to discard.

## The no-key flow (default, in-agent)

Generation is the only step that needs a model, and in an agent that model is YOU
(or a subagent), billed to the session you already pay for. No API key is needed.
The CLI does the deterministic work; you fill the tests in between.

1. Plan (no key). Build spec + façade requests for each unit under test:
   `testbotpro plan --unit <name> --impl <file.ts> --spec <spec.md> --work .testbotpro/work`
   (or `--targets <file.json>` for several units). Add `--modes adversarial,property`
   to also generate property-based tests (seeded fast-check invariants derived
   from the spec) alongside the example-based ones; each (unit, mode) pair gets
   its own request and test file. For a running web app, use a `--targets` file
   with a `kind: "e2e-http"` target (spec + HTTP contract + seeded users) and
   `--modes e2e-http` for authorization/contract tests against the live app, or
   `--modes e2e-browser` for UI-observable Playwright tests. The browser mode
   needs a Playwright browser (`pnpm exec playwright install chromium`); without
   one it degrades to a non-blocking environment result, and authorization
   coverage stays in the HTTP mode regardless.
2. Generate, preserving the barrier. List the requests:
   `testbotpro requests --work .testbotpro/work`
   For EACH request, spawn a fresh subagent whose context is ONLY that request
   file (it contains `specText`, `facade`, `mode`, and `importSpecifier`). The
   subagent must not be given the implementation. It writes a Vitest file that
   imports the unit from the `importSpecifier` (`@subject`) and saves it to the
   request's `testPath`. For `property` requests the subagent must use fast-check
   with a FIXED seed and bounded numRuns in every `fc.assert` (unseeded
   properties get demoted as non-reproducible). See `harness/claude/README.md`
   for the exact dispatch.
   If the subagent returns the code as a message instead of writing the file,
   strip any prose preamble or sign-off before saving — the file must start at
   the first line of code (provider paths do this automatically).
3. Judge (no key). Run the tests against the real implementation, triage, report:
   `testbotpro judge --work .testbotpro/work`
   Findings land in `.testbotpro/work/findings.{md,json,sarif}`, and each
   candidate bug gets a classification request in
   `.testbotpro/work/classify/requests/`.
4. Classify (no key — YOU are the classifier). List the pending requests:
   `testbotpro classify --work .testbotpro/work --list`
   For each, read the request JSON (it holds the spec, its claims with
   authority, the façade, the test code, and the failure evidence — never the
   implementation; judge the failure against the spec, not the code) and write
   a verdict JSON to its `responsePath`:
   `{ "findingId": ..., "classification": "spec-violation" | "spec-ambiguity" |
   "test-wrong" | "environment", "violatedClaimId": <claim id or null>,
   "rationale": "...", "confidence": 0..1 }`
5. Report (no key). Merge verdicts, compose confidence, rewrite the reports:
   `testbotpro report --work .testbotpro/work`
   Surface the spec-violations (real bugs) and spec-ambiguities (questions for
   the user, never blocking) separately. Steps 4-5 are optional: skipping them
   leaves the mechanical findings standing.

## Keep the barrier honest

Check what your harness can guarantee: `testbotpro capabilities --harness <id>`.
- If `cleanSubagent` is true (e.g. claude-code): use the subagent step above. The
  barrier is structural and findings keep full confidence.
- If it is false: you may write the tests in the main session, but you have
  already seen the implementation, so the barrier is advisory only. Pass the
  reported cap to judge: `testbotpro judge --work ... --confidence-cap <n>`, and
  say so when you present findings. Do not pretend the barrier held.

Never read the implementation while writing a test, and never weaken an assertion
to match what the code appears to do. Assert what the spec says.

## CI / headless (needs a key)

When no agent is present, a provider fills the tests instead of a subagent:
`testbotpro run --targets <file.json> --provider <id>` (anthropic | openai |
command). The key lives only here. This is also the path the GitHub Action uses.

## Not for

Generating tests that merely pass, raising coverage for its own sake, or testing
code with no spec to test against (derive or ask for the intended behavior first).
