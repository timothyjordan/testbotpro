# How testbotpro works

The chain from spec to gate, and how the black-box barrier is enforced and then proven.

## Why this exists

A test is a claim about what your code is supposed to do. That is where its value comes
from. The suite passes, so the thing you meant still happens, and it will keep happening
after the next refactor. Unit tests make that claim about one function's contract. E2E
tests make it about the promise a user actually experiences, through the network, the
browser, or the CLI.

All of that value depends on where the claim came from.

Ask a coding agent to test the code it just wrote and the cheapest path is to run the
function, look at what comes out, and assert that. Nothing about this is malicious. It is
the shortest route to a green suite, and a green suite is what it was asked for. But a
test written that way passes by construction. It encodes the current behavior, bugs
included, and then guards the bug. If the function forgets to reject a malformed input,
the test records that malformed input is accepted, and every future run confirms it. The
bug becomes the oracle.

That is the agent echo chamber. The same context writes the code, writes the test, and
grades the result. More tests, no more truth.

testbotpro breaks the loop by writing tests from intent instead of from result. The
intended behavior is captured up front in a spec. The test writer sees that spec and the
unit's type signature, never the implementation body. So when a test fails, the failure
means something specific: the code and the stated intent disagree.

The rest of this file is how that separation gets built, enforced, and measured. If you
want the evidence before the machinery, jump to [the benchmark](#9-the-empirical-proof)
and [the honest gaps](#10-the-honest-gaps).

`README.md` states the thesis. `SKILL.md` tells the host agent what to run. This file
explains the mechanism: how a spec becomes an oracle, what the test writer can and cannot
see, how a test that cheated or misfired is detected, and how a finding earns the right to
fail a build.

## Contents

- [How testbotpro works](#how-testbotpro-works)
  - [Why this exists](#why-this-exists)
  - [Contents](#contents)
  - [The one invariant](#the-one-invariant)
  - [Who does what](#who-does-what)
  - [1. Spec generation (the oracle)](#1-spec-generation-the-oracle)
    - [What the generated draft can and cannot give you](#what-the-generated-draft-can-and-cannot-give-you)
    - [Headings decide how much a claim can matter](#headings-decide-how-much-a-claim-can-matter)
    - [Negative claims](#negative-claims)
  - [2. The façade (the structural barrier)](#2-the-façade-the-structural-barrier)
  - [3. Plan: the request file is the writer's entire universe](#3-plan-the-request-file-is-the-writers-entire-universe)
  - [4. Isolation in the subagent](#4-isolation-in-the-subagent)
  - [5. Judge: run against the real code, in a separate process](#5-judge-run-against-the-real-code-in-a-separate-process)
  - [6. How it detects that the writer cheated or misfired](#6-how-it-detects-that-the-writer-cheated-or-misfired)
  - [7. Stage 2 classifier, also blind](#7-stage-2-classifier-also-blind)
  - [8. Confidence composition and the gate](#8-confidence-composition-and-the-gate)
  - [9. The empirical proof](#9-the-empirical-proof)
  - [10. The honest gaps](#10-the-honest-gaps)
  - [The short version](#the-short-version)
  - [Glossary](#glossary)

## The one invariant

The test oracle never comes from the code under test. Everything below is machinery to
enforce that and then to prove it held. `AGENTS.md` states it as a hard convention: the
body-stripped façade (`src/sandbox/facade.ts`) is the structural barrier, and it stays
intact.

## Who does what

When using testbotpro, three parties are involved. The split between them is the primary
design.

**You, the developer.** You supply the intent: the task, the plan, the issue, whatever
says what this code is for. You review the spec before any test is written, and you decide
what to do with the findings. If the intent is missing, you get asked for it.

**The host agent.** Claude Code, or whatever coding agent is driving. It picks the units,
writes the spec from your intent, runs the CLI, spawns the test writers, and later acts as
the classifier that labels each failure. It has already read your implementation, which is
exactly why it isn't allowed to write the tests itself.

**The clean subagent.** One per test request, spawned fresh with an empty context. It
writes a test file and does nothing else. It is the only thing that ever authors a test,
and it cannot see your code.

The CLI itself never calls a model. `spec`, `plan`, `judge`, and `report` are
deterministic and keyless: they assemble files, run vitest in a child process, and do
arithmetic. Every step that needs judgment is done by the host agent or by a subagent it
spawns, billed to your existing Claude Code subscription rather than to an API key.

| Step                  | Who                  | What happens                                            |
| --------------------- | -------------------- | ------------------------------------------------------- |
| Pick the units        | host agent           | from your ask, the diff, or the issue                    |
| Write `spec.md`       | host agent           | from your intent, then shown to you before anything runs |
| `spec` (optional)     | CLI                  | scaffolds a draft spec from the type signature           |
| `plan`                | CLI                  | writes one request file per unit and mode                |
| Write the tests       | one subagent each    | spec plus signature in, a test file out                  |
| `judge`               | CLI                  | runs the tests against the real code, triages failures   |
| `classify` (optional) | host agent           | labels each failure against the spec                     |
| `report`              | CLI                  | composes confidence, writes the findings                 |

## 1. Spec generation (the oracle)

The spec is the oracle: a written statement of what the code is supposed to do, and the
only thing the tests are allowed to check against. It is the one artifact in this pipeline
that comes from human intent, so everything downstream inherits its quality.

The host agent writes it, one spec per unit, and shows it to you before the pipeline
continues. Here is the whole sequence:

1. **Pick the units.** A unit is one exported function, the thing under test. In the E2E
   modes a unit is a running app or a published CLI instead.
2. **Write one `spec.md` per unit, from intent only.** Allowed sources: the task, the
   plan, the PR or issue, docstrings, declared types, the README. Never the implementation
   body. If the intent cannot be recovered from any of those, the host agent asks you
   rather than reverse-engineering it from the code. Specs are written to
   `<project>/.testbotpro/specs/<unit>.md`.
3. **Optionally start from a generated draft.** `npx testbotpro spec --impl <file> --unit <name>`
   scaffolds one. This is a head start, not a required step.
4. **Promote the claims that matter.** Promoting means moving a claim under a stronger
   heading. The heading sets how much a claim counts, so this is the step that decides
   which claims are allowed to fail a build.
5. **List the targets**, pairing each unit with its implementation and its spec:
   `[{ "unit": "clamp", "impl": "/abs/path/src/clamp.ts", "spec": "/abs/path/.testbotpro/specs/clamp.md" }]`
6. **Run `plan`** against that targets file.

The intended behavior captured in step 2 can't be done by testbotpro on your behalf
because it must come from somewhere outside the code. If you already wrote a plan with
Claude Code, that plan is the intent, and the host agent's job here is translation: one
spec per unit, in the spec grammar, with your acceptance criteria landing under
`## Acceptance criteria`. You review the result. What cannot be automated is deciding what
the code is supposed to do, not typing it out.

### What the generated draft can and cannot give you

The `spec` command proposes only the claims it can derive from what it can see, which is
the type signature and the docstring: type postconditions, totality, immutability, and
some proposed algebraic properties. It cannot know the acceptance criteria in your issue,
and it cannot know anything your types do not encode. It also files everything it proposes
under the weakest headings, so nothing it writes can fail a build on its own.

So treat the draft as a checklist to edit. Keep the claims that match what you actually
meant, delete the ones that do not, add the ones only you know, and move the important
ones up. Even the drafting command reads only the body-stripped declaration, never the
implementation body, and it round-trips its own output through the spec parser as a
self-check (`src/spec/scaffold.ts`, `src/spec/invariants.ts`).

### Headings decide how much a claim can matter

The heading a bullet sits under is a typed field. The parser reads it, maps it to a
source, and assigns an authority number from 1 to 5 (`src/spec/load.ts`,
`src/spec/schema.ts`). That number is multiplied into the confidence of any failure of
that claim (section 8).

| Heading                                          | Source     | Authority     |
| ------------------------------------------------ | ---------- | ------------- |
| `## Acceptance criteria`                         | acceptance | 1 (strongest) |
| `## Must` / `## Should` (and the `not` variants) | spec       | 2             |
| `## Behavior` / `## Notes`                       | docs       | 3             |
| inferred from types                              | types      | 4             |
| inferred from names                              | names      | 5             |

Authority is fixed in the spec before any test exists, so nothing downstream can raise it.
The agent that writes a test cannot make its own claim count for more, and neither can the
one that later classifies the failure. The same reproduced, fidelity-clean failure
composes to 0.85 under `## Acceptance criteria`, which fails the build, and 0.72 under
`## Notes`, which only reports. Same bug, same test, different heading.

This is why promoting claims matters. A scaffolded draft sits at authority 3 or weaker, so
a spec left exactly as generated can report findings but can never block a build. Moving a
claim into `## Should` or `## Acceptance criteria` is what gives it teeth.

### Negative claims

A bullet counts as negative if its heading says so (`## Must not`, `## Should not`) or if
its own text signals prohibition: "must not", "never", "reject", "cannot". Text wins over
heading, so a negative claim survives being filed in the wrong section.

They get their own handling because they are the claims an implementation-derived test can
never produce. A test written by reading the code can only describe what the code does. A
prohibition is about what must never happen, and in a passing implementation that leaves
nothing to observe. If the code forgets to reject a malformed input, a code-derived test
writes down that the input is accepted and passes forever. Only stated intent can say it
should have been rejected.

"First class" is concrete here. The negative kind travels with the claim into the test
request, and every generator prompt instructs the writer to cover negative claims as tests
in their own right rather than as afterthoughts (`prompts/adversarial-spec-only.md`,
`prompts/property-spec-only.md`, and the E2E prompts).

## 2. The façade (the structural barrier)

The façade is what the test writer sees instead of your code: the unit's public type
signature with every function body deleted.

It is produced by running the TypeScript declaration emitter with `emitDeclarationOnly`
(`src/sandbox/facade.ts`), the same compiler step that generates the `.d.ts` files shipped
alongside a published package. Here is a real corpus unit and the façade it produces:

```ts
// benchmark/corpus/ts-mini/clamp/correct.ts (never leaves the repo)
/** Constrain a number to the inclusive range [min, max]. */
export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}
```

```ts
// the façade (all the test writer gets)
/** Constrain a number to the inclusive range [min, max]. */
export declare function clamp(value: number, min: number, max: number): number;
```

Names, parameter types, return type, and the docstring survive. The three lines that
decide the answer are gone.

Using the compiler rather than a regex is the load-bearing choice. Stripping bodies by
pattern is a best-effort text hack: nested braces, a `}` inside a string or a template
literal, a decorator, an arrow function in a default parameter, and the strip leaks. One
leak hands the writer the implementation, silently, and the barrier is gone for that unit.
The emitter cannot leak a body because it never copies one. It re-emits declarations from
the type graph it built. Bodies are absent by construction, not by pattern matching.

Two more details worth knowing:

- **Scoping.** A naive concat of every emitted `.d.ts` hands the writer a whole package's
  public API. So the façade keeps the entry module's own declarations plus only the types
  those signatures transitively reference, inlined. Unrelated sibling runtime exports get
  dropped.
- **JSDoc survives deliberately.** A docstring is intent, not implementation, so it stays.

The façade also handles `.d.ts` entries, JSDoc-typed JavaScript, and named re-export
barrels up to depth 5. `export *` renames are dropped rather than guessed.

For the E2E modes the equivalent barrier is a rendered contract instead of a façade: the
observable HTTP surface (routes, auth scheme, which seeded user owns what) or the
documented CLI surface (what it does, its flags, its exit codes), authored as data
(`src/e2e/contract.ts`, `src/e2e/cliContract.ts`). Same property, no app or CLI source in
the request.

## 3. Plan: the request file is the writer's entire universe

The `plan` step is deterministic and keyless. For every unit and every mode, it writes one
request file (`src/pipeline/plan.ts`) holding exactly four fields:

```json
{ "unit": "...", "mode": "...", "specText": "...", "facade": "...", "importSpecifier": "@subject" }
```

That is the full payload. No implementation path, no source, no diff. The path to your
code lives only in a separate manifest that the judge step reads later, after the tests
are already written. Whoever writes the tests next, a clean subagent or a paid provider,
only ever sees these requests.

## 4. Isolation in the subagent

Not every coding agent can isolate a subagent, so testbotpro asks the one it is running
under. `npx testbotpro capabilities --harness claude-code` reads a declared capability
table (`harness/common/capabilities.json`, `src/harness/capabilities.ts`):

```json
"claude-code":       { "cleanSubagent": true,  "fileDeny": true,  "confidenceCap": 1.0 }
"codex" / "cursor":  { "cleanSubagent": false, "fileDeny": false, "confidenceCap": 0.7 }
"unknown":           { "cleanSubagent": false, "fileDeny": false, "confidenceCap": 0.6 }
```

An unrecognized agent falls back to `unknown` and is treated as advisory rather than
quietly assumed safe. The confidence cap is what makes that real: on a harness that cannot
isolate, every finding is ceilinged below the gate, so the run reports but cannot block.

The dispatch itself is one fresh subagent per request, handed nothing but that request
file's path. The instructions in `SKILL.md` are blunt about it: "Read ONLY this file", "Do
NOT open, read, or infer the implementation", and "a failing test is a success here." The
host agent has usually read your implementation already. The subagent is what preserves
independence, because its context starts empty.

There is also a paid API path, where the same instructions ship as a system prompt
(`prompts/adversarial-spec-only.md`). Next to it sits a deliberate control
(`prompts/baseline-impl-aware.md`): read the implementation, keep only the tests that
pass. That is the industry-standard way to generate tests, kept around so the benchmark
has something to beat.

## 5. Judge: run against the real code, in a separate process

The judge step is the first time the implementation enters the picture, and it enters as a
running program rather than as text to read.

Each test is written into a fresh temp directory with a randomly named path, alongside a
generated vitest config that points the test's `@subject` import at the real
implementation file. Vitest then runs as a separate child process, and testbotpro reads
its JSON output (`src/sandbox/execute.ts`). What comes back is pass or fail plus the
assertion text. Never source.

That is the second half of the barrier. The test writer saw a type signature; the runner
mounts the actual code, but only at run time and only in another process, and hands back a
result rather than an implementation. Each test runs several times (three by default) so
that a failure can be checked for reproducibility, and then the failures go through
mechanical triage (`src/pipeline/judge.ts`).

## 6. How it detects that the writer cheated or misfired

Nothing here asks a model to grade the subagent's honesty. These are behavioral checks on
the artifact the subagent produced, and they all live in one place
(`src/triage/mechanical.ts`).

**Spec-fidelity lint** is the cheat detector. It collects every literal value the test
asserts on and flags any that appears nowhere in the spec. The reasoning is simple: a test
derived from the spec asserts the spec's expected values, while a test that transcribed
the implementation asserts values the spec never mentions. Unsupported literals multiply
the finding's confidence by 0.7. The check is attributed per test case, not per file, so
one sloppy sibling test cannot drag a clean finding below the gate.

**Fail first, explain second.** A finding exists only if a test actually failed against
the real implementation. Nothing is ever reported from reading a test.

**Reproduction.** A test that failed in every run is a candidate bug. Mixed results are
demoted to flaky at 0.15 confidence.

**Self-failing assertion.** When the runner reports `expected X to be Y` and both sides
render identically, the test built a fresh object inside the matcher and compared it by
reference. Such a test can never pass against any implementation, so it is demoted to
test-wrong at 0.2.

**Matcher crash.** A non-assertion error whose first stack frame sits inside chai or vitest
means the matcher itself blew up and the subject was never compared, so the finding is
demoted. A `TypeError` whose first frame is in the test or the subject is left alone,
because that is the code under test crashing, which is a real finding.

**Environment error.** Module resolution failures (a missing module, a CJS and ESM
mismatch, an unexported subpath) drop to 0.1, so a broken install never masquerades as a
bug.

**Seed lint.** A property-based assertion with no fixed seed is not reproducible by
construction, so the finding carries a note explaining why the flake demotion probably hit
it (`src/pipeline/judge.ts`).

## 7. Stage 2 classifier, also blind

Every candidate bug gets a classification request containing the spec text, the claims and
their authority, the façade, the test code, and the failure evidence. It does not contain
the implementation (`src/pipeline/judge.ts`).

The host agent reads that request and labels the failure as a spec violation, a spec
ambiguity, a wrong test, or an environment problem. The label is a judgment about the
failure against the spec, not against the code sitting in the host agent's own context.

## 8. Confidence composition and the gate

Every finding ends up as a single number, and that number is a product of four things
(`src/classify/confidence.ts`):

**reproduction rate x spec fidelity x classifier confidence x claim authority**

Authority weights are 1.0 for acceptance and spec claims, 0.85 for docs, 0.7 for types,
and 0.55 for names. So a violation of a claim inferred from a function's name cannot reach
the 0.8 gate no matter how convincingly it fails. Spec ambiguity is hard-capped at 0.5 and
never gates, because an ambiguity is a question for you, not a defect. A classifier
response that fails validation caps at 0.75, just under the gate, so an unparseable model
answer can never block a build.

Two ratchets that only turn downward:

- The report step keeps the lower of the composed value and the confidence the finding
  already carried, so composition can refine a number down but never up, and any advisory
  cap survives.
- The harness cap is applied back at judge time. Run without a clean subagent and every
  finding is ceilinged at 0.7 or 0.6, below the gate, so a run with no structural barrier
  can report but cannot block.

The gate itself (`src/pipeline/gate.ts`) lets through only reproduced candidate bugs and
classified spec violations at 0.8 or above. Everything else reports and stays out of the
way, which is what keeps a gate from crying wolf until someone turns it off.

## 9. The empirical proof

The benchmark is how the barrier gets validated instead of asserted (`src/benchmark/run.ts`).

Each corpus item ships three files: a correct implementation, a buggy one, and a spec. The
spec-only modes see the spec and the façade. The baseline control sees the buggy source.
The evaluation holds itself to the same barrier it tests: the generator never sees the
correct implementation. Scoring then runs the generated tests twice, against the buggy
implementation to ask whether the bug was caught, and against the correct one to ask
whether the suite raises false alarms.

Passing `--mutation` replaces the single hand-authored bug with many labeled mutants
generated from the correct implementation, using Stryker where available and a built-in
engine otherwise, and reports a mutation score over a large labeled set rather than a
single case.

`benchmark --classify` scores the classifier the same way
(`src/benchmark/classifierPrecision.ts`), because the corpus supplies ground truth for
free. A finding whose test fails on the buggy implementation and passes on the correct one
is a true spec violation. One that fails on both encodes a wrong test. The scoring runs
the real classifier over every candidate bug and composes confidence exactly as the report
step does, so the false-block count reflects what would actually reach a gate. That path
needs a provider key, which is why it sits behind its own flag instead of in the offline
matrix.

If a spec-only mode were quietly peeking at the implementation, it would score like the
baseline. It does not, and that gap is the measurement.

## 10. The honest gaps

Three things are enforcement by construction rather than by check, worth knowing before trusting
the barrier blindly:

1. **Nothing lints the generated test for an absolute-path import of the implementation.** Relative
   imports break naturally, since the test runs from a random UUID temp dir, but an absolute path
   would resolve. The defense today is that the subagent was never told the path. Tracked as
   [TJ-1601](https://linear.app/timothyjordan/issue/TJ-1601/lint-generated-tests-for-absolute-path-imports-that-bypass-the-subject).
2. **`fileDeny: true` for claude-code is declared in `capabilities.json`, not verified at runtime.**
   The real isolation is the empty subagent context plus the request-only prompt.
3. **The host agent authors the spec while holding the implementation in context.** `SKILL.md` names
   this as barrier honesty: every claim must trace to stated intent, and the spec is shown to the
   user before proceeding so the oracle is visible.

## The short version

The façade removes bodies with the compiler, the request file limits the subagent to spec plus
façade, the clean subagent starts with no context, judge mounts the real code only at run time in a
separate process, and the fidelity lint plus reproduction plus authority weighting turn "did it
cheat" into a confidence number that decides whether it can block CI.

## Glossary

**Oracle (test oracle).** The source of truth a test compares against: what the code is
*supposed* to do. In testbotpro the oracle is the spec, never the implementation. This is
the term the whole design turns on.

**Unit.** The thing under test. One exported function in the normal modes; a running app
or a published CLI in the E2E modes.

**Target.** A unit paired with its implementation path and its spec path. A **targets
file** is the JSON array of those, and it is what `plan` consumes.

**Mode.** Which kind of test to generate: `adversarial` (spec-only unit tests),
`property` (invariants via fast-check), `e2e-http`, `e2e-browser`, `e2e-cli`, and
`baseline` (the impl-aware control used only in the benchmark).

**Claim.** One bullet in a spec. Carries a kind (positive or negative), a source, and an
authority number.

**Authority.** How much a claim is allowed to matter, 1 (strongest) to 5, set by the
heading it sits under. It multiplies into final confidence, so it decides whether a
violation can fail a build.

**Promote.** Move a claim into a stronger heading (`## Should`, `## Acceptance criteria`)
so it carries gating authority. Scaffolded drafts never start there.

**Negative claim.** A claim about what must never happen ("must not", "never", "reject",
"cannot"). Recognized from the heading or the bullet text.

**Façade.** The unit's public type signature with every function body removed, emitted by
the TypeScript compiler. What the test writer is allowed to see.

**Contract.** The E2E equivalent of a façade: a rendered description of the HTTP or CLI
surface, with no app source.

**Barrier (black-box barrier).** The whole set of mechanisms keeping the implementation
out of the test writer's view: façade, request file, clean subagent, run-time-only
mounting.

**Request file.** The four-field JSON handed to the test writer (`unit`, `mode`,
`specText`, `facade`, plus the import specifier). Its entire universe.

**Host agent.** The coding agent driving testbotpro (Claude Code, for example). It writes
the spec, runs the CLI, spawns the test writers, and classifies failures. It has read your
implementation, so it never writes a test itself.

**Clean subagent.** A fresh agent whose context starts empty and contains only one request
file. What makes independence real, given the host agent has usually already read the
implementation.

**Harness.** The tool driving testbotpro (claude-code, codex, cursor, unknown). Each
declares what isolation it can offer.

**Confidence cap.** The ceiling a harness imposes on every finding. Without a clean
subagent the cap sits below the gate, so a run can report but never block.

**Judge.** The stage that runs generated tests against the real implementation in a
separate process, N times, then applies mechanical triage.

**Reproduction.** Failing in every run. Mixed results are demoted as flaky.

**Fidelity lint.** The cheat detector. Flags asserted literals that appear nowhere in the
spec, since those suggest the test transcribed behavior instead of intent.

**Finding.** One reported result: a failure plus its classification and confidence.

**Candidate bug.** A finding that reproduced and survived mechanical triage, before the
classifier has labeled it.

**Triage.** Sorting failures into `spec-violation` (code disagrees with the spec),
`spec-ambiguity` (the spec did not say), `test-wrong` (the test is broken), and
`environment` (the setup is broken).

**Gate.** The CI decision. A **blocking finding** is a reproduced candidate bug or
classified spec violation at or above 0.8 confidence; everything else reports only.

**Corpus.** The benchmark's labeled fixtures, each shipping `correct.ts`, `buggy.ts`, and
`spec.md`, which is what makes scoring possible.

**Mutation score.** The share of injected labeled bugs (mutants) a generated suite
catches. Measured over many mutants rather than one hand-authored bug.
