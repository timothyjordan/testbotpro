---
title: How it works · testbotpro
description: The chain from spec to CI gate: how testbotpro keeps the test oracle out of the code under test, how a test that cheated gets caught, and how a finding earns the right to fail a build.
updated: 2026-12-11
---

# How it works

The test oracle never comes from the code under test. Everything below is machinery to
enforce that one rule and then to prove it held: how a spec becomes an oracle, what the test
writer can and cannot see, how a test that cheated is detected, and how a finding earns the
right to fail a build.

## Why this exists

A test is a claim about what your code is supposed to do. That is where its value comes
from. The suite passes, so the thing you meant still happens, and it keeps happening after
the next refactor. Unit tests make that claim about one function's contract. E2E tests make
it about the promise a user actually experiences. All of that value depends on where the
claim came from.

Ask an agent to test the code it just wrote and the cheapest path is to run the function,
look at what comes out, and assert that. Nothing about this is malicious; it is the shortest
route to a green suite, and a green suite is what it was asked for. But a test written that
way is guaranteed to pass. It records the current behavior, bugs included, and then guards
them. If the function forgets to reject a malformed input, the test writes down that the
input is accepted, and every future run confirms it. **The bug becomes the oracle.**

That is the agent echo chamber: the same context writes the code, writes the test, and
grades the result. More tests, no more truth.

testbotpro breaks the loop by writing tests from intent instead of from result. The intended
behavior is captured up front in a spec. The test writer sees that spec and the unit's type
signature, never the implementation body. So when a test fails, the failure means something
specific: the code and your stated intent disagree.

## What it works on

| surface | languages | what it needs |
|---|---|---|
| `adversarial`, `property` | TypeScript or JavaScript | An exported function. A JSDoc-typed `.js` file works as well as a `.ts` one; an untyped file still works, with a thinner signature, so the spec carries more of the oracle. |
| `e2e-http` | Any language | A start command you supply. The app prints `TESTBOTPRO_PORT=<n>` when it listens, serves a health route, and serves a reset route that re-seeds state between runs. |
| `e2e-cli` | Any language | A binary to run. The contract is written from `--help` and your README, so the implementation language never comes up. |
| `e2e-browser` | Any backend | Same start command, `TESTBOTPRO_PORT=<n>`, health route, and reset route as `e2e-http`, plus `@playwright/test` and an installed Chromium browser. |

Running the generated tests needs Node 22 or newer, whatever the subject is written in.
testbotpro emits standard Vitest and Playwright files, so they run in your normal test
command.

## Who does what

Three parties are involved, and the split between them is the design.

- **You.** You supply the intent: the task, the plan, the issue. You review the spec before
  any test is written, and you decide what to do with the findings. If the intent is
  missing, you get asked for it.
- **The host agent.** Whatever coding agent is driving (Claude Code, Antigravity, Cursor,
  Codex, and similar). It picks the units, writes the spec from your intent, runs the CLI,
  and labels each failure. It has already read your implementation, which is exactly why it
  is not allowed to write the tests.
- **The clean subagent.** One per test request, spawned fresh with an empty context. It
  writes a test file and does nothing else. It is the only thing that ever authors a test,
  and it cannot see your code.

| step | who | what happens |
|---|---|---|
| Pick the units | host agent | From your ask, the diff, or the issue. |
| Write `spec.md` | host agent | From your intent, then shown to you before anything runs. |
| `spec` (optional) | CLI | Scaffolds a draft spec from the type signature. |
| `plan` | CLI | Writes one request file per unit and mode. |
| Write the tests | one subagent each | Spec plus signature in, a test file out. |
| `judge` | CLI | Runs the tests against the real code, triages failures. |
| `classify` (optional) | host agent | Labels each failure against the spec. |
| `report` | CLI | Composes confidence, writes the findings. |

Writing a test needs a model. The question is which one, and who pays. In the keyless
in-agent flow no model runs inside the CLI: every step needing judgment is handed to the
host agent or a subagent it spawns, billed to the subscription you already have. In CI there
is no agent to hand it to, so `generate` and `run` call a provider directly. That is the one
path that needs a key, and it sees the same request file a subagent would.

## The chain

### 1. The spec is the oracle

A written statement of what the code is supposed to do, and the only thing the tests are
allowed to check against. It is the one artifact that comes from human intent, so everything
downstream inherits its quality. One spec per unit.

If you already wrote a plan with your coding agent, that plan *is* the intent. The host
agent's job here is translation: one spec per unit, in the spec grammar, with your
acceptance criteria landing under `## Acceptance criteria`. What cannot be automated is
deciding what the code is supposed to do, not typing it out.

The heading a claim sits under decides how much it can matter. The parser turns it into an
authority number, and that number multiplies into the confidence of any failure of that
claim.

| heading | source | authority |
|---|---|---|
| `## Acceptance criteria` | acceptance | 1 (strongest) |
| `## Must` / `## Should` (and the `not` variants) | spec | 2 |
| `## Behavior` / `## Notes` | docs | 3 |
| inferred from types | types | 4 |
| inferred from names | names | 5 |

One failure, reproduced in every run, asserting only values the spec mentions, and
classified at 0.85 confidence, scores 0.85 under `## Acceptance criteria` and fails the
build. The same failure scores 0.72 under `## Notes` and only gets reported. Same bug, same
test, different heading.

Negative claims ("must not", "never", "reject") get their own handling, because they are the
claims an implementation-derived test can never produce. A test written by reading the code
can only describe what the code does. A prohibition is about what must never happen, and in
a passing implementation that leaves nothing to observe.

### 2. The façade removes the answer

The test writer sees your unit's public type signature with every function body deleted. It
is produced by the TypeScript declaration emitter, the same compiler step that generates the
`.d.ts` files shipped with a published package.

Your code, which never leaves the repo:

```ts
/** Constrain a number to the inclusive range [min, max]. */
export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}
```

The façade, which is all the test writer gets:

```ts
/** Constrain a number to the inclusive range [min, max]. */
export declare function clamp(value: number, min: number, max: number): number;
```

Names, parameter types, return type, and the docstring survive. The three lines that decide
the answer are gone. The compiler is what makes this reliable: it rebuilds each declaration
from the types it already resolved, so there is no step where a body could survive. Deleting
bodies with a search-and-replace pattern would mean counting braces, and braces also appear
inside strings, template literals, regular expressions, and default parameter values.

### 3. The request file is the writer's entire universe

For every unit and every mode, `plan` writes one request file. This is a real one, produced
by running `plan` against the `clamp` example in the repo:

```json
{
  "unit": "clamp",
  "mode": "adversarial",
  "language": "typescript",
  "specText": "# clamp\n\n> Constrain a number to the inclusive range [min, max].\n\n## Should\n- return the value unchanged when it is within [min, max]\n- return min when the value is below min\n- return max when the value is above max\n\n## Should not\n- never return a value greater than max\n- never return a value less than min\n",
  "facade": "/** Constrain a number to the inclusive range [min, max]. */\nexport declare function clamp(value: number, min: number, max: number): number;",
  "importSpecifier": "@subject"
}
```

That is the whole payload. The writer gets the intended behavior, the shape of the thing,
and a name to import it by. It does not get the path to your file, your source, or the diff.
Your implementation path lives in a separate manifest that `judge` reads later, after the
tests are written.

### 4. The subagent starts empty

One fresh subagent per request, handed nothing but that request file's path. Its
instructions are blunt: read only this file, do not open or infer the implementation, and a
failing test is a success here. The host agent has usually read your implementation already.
The subagent is what preserves independence, because its context starts with nothing in it.

### 5. Judge runs the real code, in a separate process

This is the first time your implementation enters the picture, and it enters as a running
program rather than as text to read. Each test is written into a fresh temp directory with a
random name, wired to import the real file, and run by Vitest as a separate child process.
What comes back is pass or fail plus the assertion text. Never source. Each test runs three
times by default, so a failure can be checked for reproducibility.

### 6. A test that cheated leaves a trace

No model is asked to grade the subagent's honesty. These are mechanical checks on the test
file it produced.

- **Barrier-bypass lint.** Inspects the TypeScript AST for imports or filesystem reads that
  bypass the sandbox alias (`@subject`, `@target`, or `@cli`): absolute paths, `file://`
  URLs, `../` escapes, dynamic `import()`/`require()`/`vi.mock`, and direct `fs` reads of
  the subject path. Any hit caps findings at 0.5 and skips Stage-2 classification so a
  bypassed test can never fail CI.
- **Fidelity lint.** Collects every literal the test asserts on and flags any that appears
  nowhere in the spec. A test derived from the spec asserts the spec's values; one
  transcribed from the code asserts values the spec never mentions. Attributed per test
  case, so one sloppy sibling cannot drag a clean finding below the gate.
- **Fail first.** A finding exists only if a test actually failed against the real
  implementation. Nothing is reported from reading a test.
- **Reproduction.** Failed in every run means candidate bug. Mixed results are demoted to
  flaky at 0.15.
- **Self-failing assertion.** When both sides of the comparison render identically, the test
  built a fresh object inside the matcher. It can never pass against any implementation, so
  it drops to 0.2.
- **Matcher crash.** When the error comes from inside the matcher, the subject was never
  compared, so the finding is demoted. A crash in the subject itself is left alone, because
  that is a real finding.
- **Environment error.** Module resolution failures drop to 0.1, so a broken install never
  masquerades as a bug.

### 7. Confidence decides what can fail a build

Every finding ends up as one number, the product of four things:

```text
reproduction rate x spec fidelity x classifier confidence x claim authority
```

A violation of a claim inferred from a function's name cannot reach the 0.8 gate no matter
how convincingly it fails. Spec ambiguity is capped at 0.5 and never gates, because an
ambiguity is a question for you, not a defect. Two rules can only lower a number, never
raise it: the report step keeps the lower of the composed value and what the finding already
carried, and a harness that cannot isolate a subagent caps everything below the gate. Only
reproduced candidate bugs and classified spec violations at 0.8 or above can fail CI.

## Five layers enforce the barrier

They are not equally strong. Knowing which is which is the difference
between trusting this and trusting it blindly.

| layer | how it holds | strength |
|---|---|---|
| The request is built mechanically | The compiler strips the bodies, the request carries six fields for unit targets (five for E2E), and your implementation path goes to a separate manifest the writer never receives. No model takes part in deciding what the writer sees. | Absolute. The implementation is not in the artifact. |
| The subagent starts empty | Its context contains one request file path and nothing else. | Real isolation, but it does not prevent the subagent opening a file on its own initiative. |
| The prompt forbids looking | "Read ONLY this file." "Do NOT open, read, or infer the implementation." | An instruction, with the weight an instruction carries. |
| Peeking leaves a trace | Static barrier-bypass lint flags literal bypass imports and direct `fs` reads of the subject (capping findings at 0.5 and skipping Stage 2), and fidelity lint flags asserted values absent from the spec. | The backstop. Works after the fact rather than preventing a read. |
| No isolation means no gate | On an agent that cannot spawn a clean subagent, every finding is capped below 0.8. | The run reports but cannot fail a build. |

Underneath all five sits something simpler. The subagent has no reason to cheat. Its prompt
tells it that a failing test is a success, so the reward that makes reading the
implementation attractive in an ordinary agent loop is not on offer. Most of the barrier's
strength comes from removing the motive.

### The honest gaps

Two parts of the barrier hold because of how the system is built, and nothing verifies them
at runtime:

1. **The file-deny capability is a declared value.** The table says the harness can deny
   file reads; a run never verifies it. The isolation that actually holds is the empty
   context and the request-only prompt.
2. **The host agent writes the spec with your implementation in its context.** Every claim
   has to trace to stated intent, and the spec is shown to you before anything runs, so you
   can see the oracle.

Static barrier linting catches literal absolute paths, `file://` URLs, `../` escapes,
dynamic imports with static specifiers, and direct `fs` reads of the subject path; it
cannot catch obfuscated or computed runtime paths.

## The proof

The barrier is measured, not asserted. Each benchmark item ships a correct implementation, a
buggy one, and a spec. The spec-only modes see the spec and the façade; the keep-passing
control sees only the buggy source (no spec) and keeps tests that pass, modeling automated
coverage generators rather than an agent working from a spec. Tests are then run against
both: against the buggy code to ask whether the bug was caught, and against the correct code
to ask whether the suite raises false alarms. A spec-only mode that was quietly peeking would
score like the control.

The numbers are on the home page: https://testbotpro.dev/#proof

## Glossary

- **Oracle.** The source of truth a test compares against: what the code is *supposed* to
  do. Here it is the spec, never the implementation. The term the whole design turns on.
- **Unit.** The thing under test. One exported function in the normal modes; a running app
  or a published CLI in the E2E modes.
- **Claim.** One bullet in a spec. Carries a kind (positive or negative), a source, and an
  authority number.
- **Authority.** How much a claim is allowed to matter, 1 to 5, set by the heading it sits
  under. It decides whether a violation can fail a build.
- **Promote.** Move a claim into a stronger heading so it carries gating authority.
  Scaffolded drafts never start there.
- **Negative claim.** A claim about what must never happen. The kind an
  implementation-derived test can never produce.
- **Façade.** The unit's public type signature with every function body removed. What the
  test writer is allowed to see.
- **Contract.** The E2E equivalent of a façade: the observable HTTP or CLI surface, with no
  app source.
- **Request file.** The JSON handed to the test writer: unit, mode, spec text, façade, and
  an import specifier (plus language on unit targets). Its entire universe.
- **Host agent.** The coding agent driving testbotpro. Writes the spec, runs the CLI,
  classifies failures. It has read your code, so it never writes a test.
- **Clean subagent.** A fresh agent whose context starts empty and holds one request file.
  What makes independence real.
- **Confidence cap.** The ceiling a harness imposes on every finding. Without a clean
  subagent it sits below the gate.
- **Judge.** The stage that runs generated tests against the real implementation in a
  separate process, several times, then triages.
- **Reproduction.** Failing in every run. Mixed results are demoted as flaky.
- **Barrier-bypass lint.** Static AST check that flags literal bypass imports (absolute
  paths, `file://` URLs, `../` escapes, dynamic imports) and direct `fs` reads of the
  subject path, capping findings at 0.5 and skipping Stage 2.
- **Fidelity lint.** The assertion-level cheat detector. Flags asserted literals absent from
  the spec.
- **Candidate bug.** A finding that reproduced and survived mechanical triage, before a
  classifier labels it.
- **Triage.** Sorting failures into spec-violation, spec-ambiguity, test-wrong, and
  environment.
- **Gate.** The CI decision. Only reproduced candidate bugs and classified spec violations
  at 0.8 or above can fail a build.
- **Mutation score.** The share of injected labeled bugs a generated suite catches, measured
  over many mutants rather than one.

Apache-2.0, free with no key for the local flow. Source and source-level detail:
https://github.com/timothyjordan/testbotpro/blob/main/HOWITWORKS.md
