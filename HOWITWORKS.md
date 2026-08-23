# How testbotpro works

The chain from spec to gate, and how the black-box barrier is enforced and then proven.

`README.md` states the thesis. `SKILL.md` tells the host agent what to run. This file explains
the mechanism: how a spec becomes an oracle, what the test-writer can and cannot see, how a
test that cheated or misfired is detected, and how a finding earns the right to fail a build.

## The one invariant

The test oracle never comes from the code under test. Everything below is machinery to enforce
that and then to prove it held. `AGENTS.md` states it as a hard convention: "`src/sandbox/facade.ts`
(the body-stripped façade) is the structural barrier; keep it intact."

## 1. Spec generation (the oracle)

The host agent writes `spec.md` per unit from intent only: the task, the plan, the PR/issue,
docstrings, declared types, the README. Never from the implementation body.

`npx testbotpro spec --impl <file> --unit <name>` gives you a **draft**, not the finished oracle.
`scaffoldSpec` (`src/spec/scaffold.ts:37`) calls `generateFacade` first, so even the scaffolder
only ever reads the body-stripped declaration. It proposes claims from types and JSDoc
(`src/spec/invariants.ts`), renders markdown, then round-trips it through `parseSpecMarkdown`
as a self-check. The draft carries a `DRAFT:` HTML comment telling you to promote claims before
relying on them.

The spec grammar is where the anti-cheat leverage starts, because headings carry **authority**
(`src/spec/load.ts:28`, `src/spec/schema.ts`):

| Heading                                          | Source     | Authority     |
| ------------------------------------------------ | ---------- | ------------- |
| `## Acceptance criteria`                         | acceptance | 1 (strongest) |
| `## Must` / `## Should` (and the `not` variants) | spec       | 2             |
| `## Behavior` / `## Notes`                       | docs       | 3             |
| inferred from types                              | types      | 4             |
| inferred from names                              | names      | 5             |

Negative claims are first class: a bullet is classified negative either by its heading or by its
own text ("must not", "never", "reject", "cannot"). That matters because negative claims are the
ones an implementation-derived test can never produce.

## 2. The façade (the structural barrier)

`generateFacade` (`src/sandbox/facade.ts:25`) runs the TypeScript declaration emitter with
`emitDeclarationOnly`, so every function body is gone by construction. It is not a regex strip,
it is the compiler.

Two details worth knowing:

- **Scoping.** A naive concat of every emitted `.d.ts` hands the writer a whole package's public
  API. So it keeps the entry module's own declarations plus only the types those signatures
  transitively reference, inlined. Unrelated sibling runtime exports get dropped.
- **JSDoc is preserved deliberately** (`withLeadingJsDoc`), because a docstring is intent, not
  implementation.

It also handles `.d.ts` entries, `allowJs` for JSDoc-typed JS, and named re-export barrels up to
depth 5. `export *` renames are dropped rather than guessed.

For the E2E modes the equivalent barrier is a rendered contract instead of a façade:
`renderContract` for HTTP (`src/e2e/contract.ts`), `renderCliContract` for CLI
(`src/e2e/cliContract.ts`). Same property, no app or CLI source in the request.

## 3. Plan: the request file is the writer's entire universe

`runPlan` (`src/pipeline/plan.ts:42`) is deterministic and keyless. For each target x mode it
writes `requests/<unit>.<mode>.json` containing exactly four fields:

```json
{ "unit": "...", "mode": "...", "specText": "...", "facade": "...", "importSpecifier": "@subject" }
```

That is the full payload. No `impl` path, no source, no diff. The impl path lives only in the
manifest, which the judge reads later. The comment on `runPlan` says it plainly: "Whoever fills
the tests next (a clean subagent or a provider) only ever sees these requests."

## 4. Isolation in the subagent

`npx testbotpro capabilities --harness claude-code` reads `harness/common/capabilities.json`
(`getCapabilities`, `src/harness/capabilities.ts:39`):

```json
"claude-code":       { "cleanSubagent": true,  "fileDeny": true,  "confidenceCap": 1.0 }
"codex" / "cursor":  { "cleanSubagent": false, "fileDeny": false, "confidenceCap": 0.7 }
"unknown":           { "cleanSubagent": false, "fileDeny": false, "confidenceCap": 0.6 }
```

The fallback is `unknown`, so an unrecognized harness is treated as advisory rather than silently
assumed safe.

The dispatch itself: one fresh Task subagent per request, its context being only that request
path. The prompt in `SKILL.md` says "Read ONLY this file", "Do NOT open, read, or infer the
implementation", and "a failing test is a success here." The point is that the host agent has
usually already seen the implementation. The subagent is what preserves independence, because its
context starts empty.

The system prompt for the API path (`prompts/adversarial-spec-only.md`) is the same instruction
set, and `prompts/baseline-impl-aware.md` is the deliberate control: read the implementation, keep
only tests that pass. That is the industry-standard approach, kept around so the benchmark can
beat it.

## 5. Judge: run against the real code, in a separate process

`runGeneratedTest` (`src/sandbox/execute.ts:55`) writes the test into a fresh UUID temp dir with a
generated vitest config that aliases `@subject` to the absolute impl path, then spawns vitest as a
child process and parses the JSON reporter output. The runner returns pass/fail plus assertion
text, never source. That is the second half of the barrier: the implementation is mounted only at
run time.

`runJudge` (`src/pipeline/judge.ts:35`) does this N times (default 3) for reproduction, then runs
mechanical triage.

## 6. How it detects that the writer cheated or misfired

There is no "grade the subagent's honesty" model call. There are behavioral detectors on the
produced artifact, all in `src/triage/mechanical.ts`:

**Spec-fidelity lint** (`specFidelityLint`, line 198) is the cheat detector. It pulls every literal
the test asserts on (`toBe`, `toEqual`, `toStrictEqual`, `toBeCloseTo`) and flags any that never
appears in the spec text. The reasoning: a spec-derived test asserts the spec's expected value. A
test that transcribed implementation behavior asserts values the spec never mentions. Unsupported
literals multiply confidence by 0.7. It is attributed **per test case** via AST-extracted `it()`
blocks, so one sloppy sibling test cannot drag a clean finding below the gate.

**Fail-then-explain.** A finding only exists if a test actually failed against the real
implementation. Nothing is reported from static inspection.

**Reproduction.** Failed in every run means candidate bug. Mixed pass/fail is demoted to `flaky`
at 0.15.

**Self-failing assertion** (`isSelfFailingAssertion`, line 144). When the runner prints
`expected X to be Y` and both sides render identically, the test built a fresh identity inside the
matcher and compared by reference. It can never pass against any implementation, so it is demoted
to `test-wrong` at 0.2.

**Matcher crash** (`isMatcherCrash`, line 163). A non-assertion error whose first stack frame is
inside chai or `@vitest` means the matcher itself blew up and the subject was never compared.
Demoted. A `TypeError` whose first frame is in the test or subject is left alone, because that is
the code under test crashing, which is a real finding.

**Environment error** (`isEnvironmentError`, line 184). Module resolution failures
(`ERR_MODULE_NOT_FOUND`, CJS/ESM mismatch, unexported subpath) drop to 0.1, so a bad install never
masquerades as a bug.

**Seed lint** (`seedLint`, `src/pipeline/judge.ts:139`). An `fc.assert` with no fixed seed is
non-reproducible, so the finding gets a note explaining why flake demotion probably hit it.

## 7. Stage 2 classifier, also blind

Judge writes one classify request per candidate bug containing spec text, claims with authority,
the façade, the test code, and the failure evidence. Explicitly not the implementation
(`src/pipeline/judge.ts`, the "Stage-2 handshake" block). The classifier labels the failure
`spec-violation` / `spec-ambiguity` / `test-wrong` / `environment` against the spec, not against
the code sitting in the host agent's context.

## 8. Confidence composition and the gate

`composeConfidence` (`src/classify/confidence.ts:50`): reproduction rate x fidelity x classifier
confidence x claim authority. Authority weights are 1.0 for acceptance and spec claims, 0.85 for
docs, 0.7 for types, 0.55 for names. So a violation of a name-inferred claim mathematically cannot
reach the 0.8 gate. `spec-ambiguity` is hard-capped at 0.5 and never gates. An invalid classifier
response caps at 0.75, just under the gate, so an unvalidated model string can never block a build.

Two ratchets that only move downward:

- `runReport` takes `Math.min(composed, finding.confidence)`, so composition refines down only and
  any advisory cap survives.
- `capFindingsConfidence` applies the harness cap at judge time. Run without a clean subagent and
  every finding is ceilinged at 0.7 or 0.6, below the 0.8 gate, so a no-barrier run can report but
  cannot block.

`blockingFindings` (`src/pipeline/gate.ts:12`) lets only reproduced candidate bugs and classified
spec violations at or above 0.8 fail CI. Everything else reports and stays out of the way, which is
what keeps the gate from crying wolf and getting disabled.

## 9. The empirical proof

The benchmark (`src/benchmark/run.ts`) is how the barrier gets validated rather than asserted. Each
corpus item ships `correct.ts`, `buggy.ts`, and `spec.md`. Adversarial and property modes see spec
plus façade, baseline sees the buggy source, and the eval enforces the same barrier on itself: the
generator never sees `correct.ts`. Scoring runs tests against buggy (bug caught?) and against
correct (spec fidelity, meaning no false alarms). `--mutation` replaces the single hand-authored bug
with many labeled mutants from `correct.ts` via Stryker, falling back to a built-in engine, and
reports the suite's mutation score over a large labeled set.

`benchmark --classify` (`scoreClassifierPrecision`, `src/benchmark/classifierPrecision.ts:48`)
scores stage 2 the same way, because the corpus gives ground truth for free. A candidate-bug
finding whose test fails on the buggy implementation and passes on the correct one is a true
spec-violation. One that fails on both encodes a wrong test. It runs the real classifier over every
candidate bug and composes confidence exactly as `report` does, so the false-block count reflects
what would actually reach a gate. This path needs a provider key, so it is a separate flag rather
than part of the offline matrix.

If a spec-only mode were quietly peeking, it would score like baseline. It does not, and that gap
is the measurement.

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
