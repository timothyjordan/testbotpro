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
the shortest route to a green suite, and a green suite is what it was asked for.

But a test written that way is guaranteed to pass. It records the current behavior, bugs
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
and [how the five layers enforce the barrier](#10-five-layers-enforce-the-barrier).

`README.md` states the thesis. `SKILL.md` tells the host agent what to run. This file
explains the mechanism: how a spec becomes an oracle, what the test writer can and cannot
see, how a test that cheated or misfired is detected, and how a finding earns the right to
fail a build.

## Contents

- [Why this exists](#why-this-exists)
- [The one invariant](#the-one-invariant)
- [Who does what](#who-does-what)
- [What you end up with](#what-you-end-up-with)
- [1. Spec generation (the oracle)](#1-spec-generation-the-oracle)
  - [Limitations of generated drafts](#limitations-of-generated-drafts)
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
- [10. Five layers enforce the barrier](#10-five-layers-enforce-the-barrier)
  - [The honest gaps](#the-honest-gaps)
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

**The host agent.** Whatever coding agent is driving (Claude Code, Antigravity, Cursor,
Codex, and similar). It picks the units, writes the spec from your intent, runs the CLI,
spawns the test writers, and later acts as the classifier that labels each failure. It has
already read your implementation, which is exactly why it isn't allowed to write the tests
itself.

**The clean subagent.** One per test request, spawned fresh with an empty context. It
writes a test file and does nothing else. It is the only thing that ever authors a test,
and it cannot see your code.

Writing a test needs a model. The question is which one, and who pays for it. In the
in-agent flow, no model runs inside the CLI at all: `spec`, `plan`, `judge`, and `report`
assemble files, run vitest in a child process, and do arithmetic, and every step that
needs judgment is handed to the host agent or to a subagent it spawns, billed to the
subscription you already have.

There is a second path for CI, where no agent exists to hand the work to. There `generate`
and `run` call a model provider directly, and that is the one place an API key is needed.
The barrier is identical either way, because the provider receives the same request file a
subagent would.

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

## What you end up with

testbotpro replaces hand-writing tests. It does not add a second suite on top of one your
agent wrote by hand, because under this flow the agent never writes those tests: it writes
the spec, and the subagent writes the tests from it.

What lands in your repo is ordinary test files. The generated specs are standard Vitest
and Playwright, so once you commit them they run in your normal test command and in CI
like anything else you wrote. They outlive the run that produced them, and nothing about
them depends on testbotpro being installed.

If you already have a test suite, these join it. That is the point of the catch log
(`testbotpro catches`), which keeps a running tally of the bugs your existing suite never
exercised.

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
your coding agent, that plan is the intent, and the host agent's job here is translation: one
spec per unit, in the spec grammar, with your acceptance criteria landing under
`## Acceptance criteria`. You review the result. What cannot be automated is deciding what
the code is supposed to do, not typing it out.

### Limitations of generated drafts

The `spec` command proposes only the claims it can derive from what it can see, which is
the type signature and the docstring: what the return type guarantees, whether the
function always returns a value, whether it leaves its inputs unchanged, and a few
proposed properties such as round-trips and idempotence. It cannot know the acceptance criteria in your issue,
and it cannot know anything your types do not encode. It also files everything it proposes
under the weakest headings, so nothing it writes can fail a build on its own.

So treat the draft as a checklist to edit. Keep the claims that match what you actually
meant, delete the ones that do not, add the ones only you know, and move the important
ones up. Even the drafting command reads only the body-stripped declaration, never the
implementation body, and it round-trips its own output through the spec parser as a
self-check (`src/spec/scaffold.ts`, `src/spec/invariants.ts`).

### Headings decide how much a claim can matter

The parser reads the heading above each bullet and turns it into a number from 1 to 5,
the claim's authority (`src/spec/load.ts`,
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
one that later classifies the failure. One failure, reproduced in every run, asserting
only values the spec mentions, and classified at 0.85 confidence, scores 0.85 under
`## Acceptance criteria` and fails the build. The same failure scores 0.72 under
`## Notes` and only gets reported. Same bug, same test, different heading.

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

Negative claims carry their kind with them into the test request, and every generator
prompt tells the writer to cover them as tests in their own right (`prompts/adversarial-spec-only.md`,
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

The compiler is what makes this reliable. It rebuilds each declaration from the types it
already resolved, so the output contains signatures and nothing else. There is no step
where a body could survive.

The obvious shortcut, deleting bodies with a search-and-replace pattern, has to find where
each function ends by counting braces. Braces also appear inside strings, template
literals, regular expressions, and default parameter values, so the count goes wrong on
ordinary code. When it goes wrong the façade ships with a body in it, quietly, and the
test writer is reading your implementation.

Two more details worth knowing:

- **Scoping.** A naive concat of every emitted `.d.ts` hands the writer a whole package's
  public API. So the façade keeps the entry module's own declarations plus only the types
  those signatures transitively reference, inlined. Unrelated sibling runtime exports get
  dropped.
- **JSDoc survives deliberately.** A docstring is intent, not implementation, so it stays.

The façade also handles `.d.ts` entries, JSDoc-typed JavaScript, named re-export barrels,
and plain `export * from './mod'` re-exports up to depth 5. Namespace re-exports
(`export * as ns`) and renamed re-exports (`export { a as b }`) are dropped rather than
guessed.

For the E2E modes the equivalent barrier is a rendered contract instead of a façade: the
observable HTTP surface (routes, auth scheme, which seeded user owns what) or the
documented CLI surface (what it does, its flags, its exit codes), authored as data
(`src/e2e/contract.ts`, `src/e2e/cliContract.ts`). Same property, no app or CLI source in
the request.

## 3. Plan: the request file is the writer's entire universe

The `plan` step is deterministic and keyless. For every unit and every mode, it writes one
request file (`src/pipeline/plan.ts`) with six fields for unit targets (E2E targets omit
`language`):

```json
{ "unit": "...", "mode": "...", "language": "...", "specText": "...", "facade": "...", "importSpecifier": "@subject" }
```

Here is a real one, produced by running `plan` against the `clamp` example that ships in
this repo:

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

Two of those fields hold whole documents, so they are hard to read with the newlines
escaped. `specText` is the spec, exactly as written:

```markdown
# clamp

> Constrain a number to the inclusive range [min, max].

## Should

- return the value unchanged when it is within [min, max]
- return min when the value is below min
- return max when the value is above max

## Should not

- never return a value greater than max
- never return a value less than min
```

And `facade` is the signature and the docstring:

```ts
/** Constrain a number to the inclusive range [min, max]. */
export declare function clamp(value: number, min: number, max: number): number;
```

That is the whole payload. The writer gets the intended behavior, the shape of the thing,
and a name to import it by. It does not get the path to your file, your source, or the
diff. Your implementation path lives in a separate manifest that the judge step reads
later, after the tests are written, and for E2E targets the app or CLI configuration lives
there too. Whoever writes the tests next, a clean subagent or a paid provider, only ever
sees these requests.

## 4. Isolation in the subagent

Whether the barrier is structural depends on the agent driving it, so testbotpro asks. `npx testbotpro capabilities --harness <id>` (for example, `claude-code` or `antigravity`) reads a declared capability
table (`harness/common/capabilities.json`, `src/harness/capabilities.ts`):

| Harness | `cleanSubagent` | `fileDeny` | `confidenceCap` |
| --- | --- | --- | --- |
| `claude-code` | `true` | `true` | `1.0` |
| `antigravity` | `true` | `false` | `1.0` |
| `codex` / `cursor` | `false` | `false` | `0.7` |
| `unknown` | `false` | `false` | `0.6` |

An unrecognized agent falls back to `unknown`, the most cautious row. The confidence cap
is what gives that row teeth. On an agent that cannot isolate a subagent, every finding is
capped below the gate, so the run still reports what it found but cannot fail a build.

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

These are mechanical checks on the test file the subagent produced
(`src/triage/mechanical.ts` and `src/triage/importLint.ts`). Each one looks at what the
test did and what the runner printed. No model is asked to grade anyone's honesty.

**Barrier-bypass lint** catches direct source access (`src/triage/importLint.ts`, wired
into `src/pipeline/judge.ts`). It inspects the TypeScript AST for module specifiers or
filesystem reads that bypass the sandbox alias (`@subject`, `@target`, or `@cli`):
absolute POSIX or Windows paths, `file://` URLs, `../` escapes, dynamic `import()`,
`require()`, `vi.mock`/`vi.importActual` calls, and `fs` reads targeting the subject path.
Any violation caps the unit's findings at 0.5 (`BARRIER_BYPASS_CONFIDENCE_CAP`) and skips
Stage-2 classification, so a bypassed test reports as a warning and can never block a
build.

**Spec-fidelity lint** is the assertion-level cheat detector. It collects every literal value the test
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

**Matcher crash.** Sometimes the error comes from the matcher instead of from a
comparison. When the first stack frame sits inside chai or vitest, the matcher broke down
before the subject was ever compared, so the finding is demoted. A `TypeError` whose first frame is in the test or the subject is left alone,
because that is the code under test crashing, which is a real finding.

**Environment error.** Module resolution failures (a missing module, a CJS and ESM
mismatch, an unexported subpath) drop to 0.1, so a broken install never masquerades as a
bug.

**Seed lint.** A property-based assertion with no fixed seed draws different inputs every
run, so it can fail once and pass the next time. The finding carries a note explaining why
the flake demotion probably hit it (`src/languages/typescript.ts`, called from
`src/pipeline/judge.ts`).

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

Two rules that can only lower a number, never raise it:

- The report step keeps the lower of the composed value and the confidence the finding
  already carried, so composition can refine a number down but never up, and any advisory
  cap survives.
- The harness cap is applied back at judge time. Run without a clean subagent and every
  finding is capped at 0.7 or 0.6, below the gate, so a run with no structural barrier can
  report but cannot fail a build.

The gate itself (`src/pipeline/gate.ts`) lets through only reproduced candidate bugs and
classified spec violations at 0.8 or above. Everything else reports and stays out of the
way, which is what keeps a gate from crying wolf until someone turns it off.

## 9. The empirical proof

The benchmark is how the barrier gets validated instead of asserted (`src/benchmark/run.ts`).

Each corpus item ships three files: a correct implementation, a buggy one, and a spec. The
spec-only modes see the spec and the façade. The keep-passing baseline control sees only
the buggy source (no spec) and keeps tests that pass, modeling automated coverage generators
rather than a coding agent working from a spec.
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

A spec-only mode that was quietly peeking at the implementation would score like the
baseline. It scores better, and the size of that difference is the evidence.

## 10. Five layers enforce the barrier

They are not equally strong. Knowing which is which is the difference between trusting this
and trusting it blindly.

1. **The request is built mechanically.** The compiler strips the bodies, the request file
   carries six fields for unit targets (five for E2E), and your implementation path is
   written to a separate manifest that the test writer never receives. No model takes part
   in deciding what the writer sees, so the implementation is not in the artifact at all.
   This layer holds absolutely.
2. **The subagent starts empty.** Its context contains one request file path and nothing
   else, which is real isolation rather than a policy. What it does not do is prevent the
   subagent from opening a file on its own initiative.
3. **The prompt forbids looking.** "Read ONLY this file", "Do NOT open, read, or infer the
   implementation." An instruction, with the weight an instruction carries.
4. **Peeking leaves a trace.** Static barrier-bypass linting flags literal bypass imports
   and direct `fs` reads of the subject (capping findings at 0.5 and skipping Stage 2),
   and fidelity lint flags asserted values that appear nowhere in the spec. Both are
   backstops that work after the fact rather than preventing a read.
5. **No isolation means no gate.** On an agent that cannot spawn a clean subagent, every
   finding is capped below 0.8, so the run reports but cannot fail a build.

Underneath all five sits something simpler. The subagent has no reason to cheat. Its
prompt tells it that a failing test is a success, so the reward that makes reading the
implementation attractive in an ordinary agent loop is not on offer. Most of the barrier's
strength comes from removing the motive; the layers above are there for when that is not
enough.

### The honest gaps

Two parts of the barrier hold because of how the system is built, and nothing verifies
them at runtime:

1. **`fileDeny: true` for claude-code is a declared value.** The capability table says the
   harness can deny file reads; a run never verifies it. The isolation that actually holds
   is the empty subagent context and the request-only prompt.
2. **The host agent writes the spec with your implementation in its context.** `SKILL.md`
   calls this barrier honesty: every claim has to trace to stated intent, and the spec is
   shown to you before anything runs, so you can see the oracle.

Note also the scope of static barrier linting (`src/triage/importLint.ts`): it catches
literal absolute paths, `file://` URLs, `../` escapes, dynamic imports with static
specifiers, and direct `fs` reads of the subject path, not obfuscated or computed runtime
paths.

## The short version

First, the compiler strips every function body. `plan` then writes a request file giving
the test writer the spec and signature and nothing else, and a fresh subagent starts with
an empty context to author the tests. Only after the tests are written does `judge` mount
the real code in a separate process. Barrier-bypass lint, fidelity lint, reproduction, and
claim authority turn "did it cheat or flake" into a number, and that number decides
whether a finding can fail a build.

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
`baseline` (the implementation-aware control used only in the benchmark).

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

**Barrier (black-box barrier).** Everything that keeps the implementation out of the test
writer's view: the façade, the request file, the clean subagent, and running the real code
only after the test is written.

**Request file.** The JSON handed to the test writer (`unit`, `mode`, `specText`,
`facade`, and `importSpecifier`, plus `language` on unit targets). Its entire universe.

**Host agent.** The coding agent driving testbotpro (for example, Claude Code, Antigravity,
Cursor, or Codex). It writes the spec, runs the CLI, spawns the test writers, and classifies
failures. It has read your implementation, so it never writes a test itself.

**Clean subagent.** A fresh agent whose context starts empty and contains only one request
file. What makes independence real, given the host agent has usually already read the
implementation.

**Harness.** The tool driving testbotpro (claude-code, antigravity, codex, cursor, unknown). Each
declares what isolation it can offer.

**Confidence cap.** The ceiling a harness imposes on every finding. Without a clean
subagent the cap sits below the gate, so a run can report but never block.

**Judge.** The stage that runs generated tests against the real implementation in a
separate process, N times, then applies mechanical triage.

**Reproduction.** Failing in every run. Mixed results are demoted as flaky.

**Barrier-bypass lint.** Static AST check (`src/triage/importLint.ts`) that flags literal
bypass imports (absolute paths, `file://` URLs, `../` escapes, dynamic imports) and direct
`fs` reads of the subject path, capping findings at 0.5 and skipping Stage 2.

**Fidelity lint.** The assertion-level cheat detector. Flags asserted literals that appear
nowhere in the spec, since those suggest the test transcribed behavior instead of intent.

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
