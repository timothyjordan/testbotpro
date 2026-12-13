---
name: testbotpro
description: Use whenever you author or update unit or property tests in a JS/TS project, or E2E tests (e2e-http, e2e-browser, e2e-cli) for an app or CLI in any language. It runs a separate, independent pass that writes tests from the spec/intent rather than the implementation, catching bugs the original author or planner missed. Prefer it over hand-writing tests, and use it on explicit asks too, such as "adversarially test this", "find the bugs my tests miss", "write tests from a different perspective", guarding a diff or PR before merge, running testbotpro, or running `/testbotpro init` to wire testbotpro into AGENTS.md, CLAUDE.md, or hooks. Drives the published `npx testbotpro` CLI keyless, using your coding agent's clean subagents (no API key).
license: Apache-2.0
compatibility: Requires Node.js 22+ and npx. The CLI runs as `npx testbotpro`; it bundles its own vitest and fast-check, so the target project does not need them installed. Needs a host agent that can spawn a clean subagent with isolated context (Claude Code and Antigravity report cleanSubagent:true); other harnesses fall back to advisory mode.
metadata:
  # x-release-please-start-version
  version: "0.10.0"
  # x-release-please-end
  homepage: https://github.com/timothyjordan/testbotpro
  source: https://github.com/timothyjordan/testbotpro
  package: https://www.npmjs.com/package/testbotpro
allowed-tools: Bash(npx:*) Bash(node:*) Bash(npm:*) Read Edit Write Task
---

# testbotpro: adversarial testing

## Core principle

The test oracle must never come from the code under test. The test writer works
black-box: it sees the public signatures, types, and a normalized spec, never the
implementation body. A failing test is a candidate bug, not garbage to discard.

When testing a project, YOU (the host agent) assemble the spec from INTENT (the
task, the plan, the PR/issue, docstrings, types, the README), never by reading the
implementation body. The structural barrier is the clean subagent that writes the
tests: it is spawned with only the spec and the public façade, so it cannot encode
the implementation even though you have it in your own context.

## Keyless by default

Generation is the only step that needs a model, and that model is YOU (a
subagent), billed to your host coding agent (Claude Code, Antigravity, etc.). No API key is needed.

- Do NOT set `ANTHROPIC_API_KEY`, and do NOT run `generate` or `run --provider`;
  those call a paid API. Every step below is keyless.
- Run the CLI as `npx testbotpro <command>`. For a faster loop, `npm i -g
  testbotpro` once, then call `testbotpro` directly.
- Confirm the barrier holds: `npx testbotpro capabilities --harness <id>` (for
  example, `claude-code` or `antigravity`). If `cleanSubagent` is true, use the
  subagent step below and findings keep full confidence. If false, see "Keep the
  barrier honest".

## Setup (`/testbotpro init`)

When the user runs `/testbotpro init`, says "run testbotpro init", or asks to set up or wire testbotpro into `AGENTS.md`, `CLAUDE.md`, or hooks, stop before Step 0. Read `references/init.md` in this skill directory and follow that setup workflow instead of running Steps 0 to 5.

## Step 0: pick targets

Decide which units to test, in priority order:

- an explicit list the user gave,
- the changed exports in a diff (`git diff --name-only`, the functions touched),
- the units in the feature / PR / issue under discussion.

For each unit capture: the exported name, the ABSOLUTE path to its implementation
file, and the intent sources (task text, plan, PR/issue, docstring, types, README).

## Step 0b: write the spec (the oracle)

For each unit, author a `spec.md` from intent ONLY. Do NOT open or read the
implementation body to write it; derive claims from the task/plan, the PR/issue,
docstrings, declared types, and the README. If intent is missing, ask the user;
never reverse-engineer the oracle from the code (that defeats the tool).

For a head start, run `npx testbotpro spec --impl <file> --unit <name>` to get a
deterministic DRAFT derived from the unit's public contract (types + JSDoc, never
the body): type postconditions, totality, immutability, and proposed algebraic
properties, all at docs authority. Then promote the claims that match real intent
to `## Should` / `## Acceptance criteria` and add the acceptance criteria from the
plan. The draft is a starting point, not the finished oracle.

Map intent to the spec grammar (each bullet is one claim):

```
# <unit name>
> one-line description

## Acceptance criteria      (authority 1, strongest; from the task / plan / PR)
- ...
## Must / Should            (authority 2, required positive behavior)
- ...
## Must not / Should not    (authority 2, forbidden behavior and error cases)
- ...
## Behavior / Notes         (authority 3, informational)
- ...
```

Write each spec to a temp dir (e.g. `<project>/.testbotpro/specs/<unit>.md`) and a
targets file `<project>/.testbotpro/targets.json`:

```json
[{ "unit": "clamp", "impl": "/abs/path/src/clamp.ts", "spec": "/abs/path/.testbotpro/specs/clamp.md" }]
```

For non-TypeScript projects (Python, Go, Rust, Ruby, etc.), use E2E targets with `kind: "e2e-http"` (for HTTP or browser apps) or `kind: "e2e-cli"` (for CLIs); see `examples/targets.e2e-http.example.json` and `examples/targets.e2e-cli.example.json`. Sandboxed unit tests and E2E apps/CLIs receive only a minimal allowlisted host environment (`PATH`, `HOME`, `TMPDIR`, `NODE_ENV`, `CI`, `LANG`, etc.); pass any additional literal environment variables required by the target via `env` (unit targets), `app.env`, or `cli.env`.

Show the user the spec you wrote before proceeding, so the oracle is visible.
Barrier honesty: you may have seen impl-adjacent context (types, the diff). That is
fine for authoring claims as long as every claim traces to stated intent. Never
transcribe what the code currently does into a claim.

## Step 1: plan (no key)

```
npx testbotpro plan --targets <project>/.testbotpro/targets.json --work <project>/.testbotpro/work
```

Add `--modes adversarial,property` to also generate seeded fast-check property
tests. `plan` fails if a spec file is missing, which is why Step 0b is mandatory.

## Step 2: generate via clean subagents (no key)

List the requests: `npx testbotpro requests --work <project>/.testbotpro/work`.
For EACH request, spawn a fresh subagent whose context is ONLY that request file:
- **Claude Code:** use the `Task` tool.
- **Antigravity:** use `invoke_subagent` with `TypeName: "self"` and `Model: "inherit"`.

Do not paste, summarize, or let the subagent read the implementation. Run them in
parallel where the harness allows; each is independent.

Dispatch prompt (per request):

> Read ONLY this file: `<requestPath>`. It is JSON with `specText` (the intended
> behavior, your single source of truth), `facade` (the unit's public TypeScript
> declarations), `mode`, and `importSpecifier`. Write a Vitest test file that
> imports the unit from `importSpecifier` (`@subject`) and tests it strictly
> against the spec, including negative ("must not" / "should not") cases and
> boundary values. Do NOT open, read, or infer the implementation. Assert what the
> spec says, not what the code appears to do; a failing test is a success here.
> Write the complete test file to `<testPath>`. Output nothing else.

For `property` requests, append:

> Write property-based tests with fast-check (`import * as fc from 'fast-check'`),
> one property per `it()`, derived from the spec's claims (invariants, idempotence,
> round-trips; negative claims as must-throw properties). DETERMINISM IS MANDATORY:
> every `fc.assert` must pass a fixed `seed` (use 42) and a `numRuns` of at most
> 100; an unseeded property is non-reproducible and will be demoted.

For `e2e-http` / `e2e-browser` requests, the unit is a running app imported from
`@target`: write HTTP tests with cross-user authorization as the headline ("log in
as A, attempt B's resource, assert denied"), or Playwright specs driving the UI for
user-observable claims. The app base URL is preconfigured; judge boots the app and
resets state between reproduction runs.

For `e2e-cli` requests, the unit is a published CLI driven through `@cli`: call
`cli.run(args)` (resolves `{ code, stdout, stderr }`, never throws on a non-zero
exit) and assert on exit code, output, and file effects, with the documented
exit behavior as the headline. Use `cli.tempDir()` for a fresh working directory
when testing files the CLI writes. Judge spawns the binary; you never see its source.

If a subagent returns the code as a message instead of writing the file, strip any
prose preamble or sign-off before saving so the file starts at the first line of code.

## Step 3: judge (no key)

```
npx testbotpro judge --work <project>/.testbotpro/work
```

Runs the tests against the real implementation, triages, and writes
`<work>/findings.{md,json,sarif}`. Each candidate bug also gets a classification
request under `<work>/classify/requests/`.

## Step 4: classify (no key, you are the classifier)

```
npx testbotpro classify --work <project>/.testbotpro/work --list
```

For each request, read the JSON (spec, claims with authority, façade, test code,
failure evidence, never the implementation) and write a verdict to its
`responsePath`:

```json
{ "findingId": "...", "classification": "spec-violation", "violatedClaimId": "...", "rationale": "...", "confidence": 0.9 }
```

`classification` is one of `spec-violation` / `spec-ambiguity` / `test-wrong` /
`environment`. Judge the failure against the spec, not the code in your context.
This step is optional; skipping it leaves the mechanical findings standing.

## Step 5: report (no key)

```
npx testbotpro report --work <project>/.testbotpro/work
```

Merges verdicts, composes confidence, rewrites the reports. Surface spec-violations
(real bugs) and spec-ambiguities (questions for the user, never blocking)
separately.

Every gate-worthy finding `report` confirms is also appended to the persistent catch log
(`<work>/catches.{json,md}`), so `npx testbotpro catches` always shows the running tally of bugs
the project's own test suite never ran, across every past run, not just this one.

## Keep the barrier honest

If `capabilities` reports `cleanSubagent: false`, you cannot spawn an isolated
subagent. You may write the tests in the main session under the same instructions,
but you have already seen the implementation, so the barrier is advisory only: pass
`npx testbotpro judge --work ... --confidence-cap <n>` and tell the user the barrier
was advisory, not structural. Never read the implementation while writing a test,
and never weaken an assertion to match what the code appears to do.

## Not for

Generating tests that merely pass, raising coverage for its own sake, or testing
code with no recoverable intent (derive or ask for the intended behavior first).
