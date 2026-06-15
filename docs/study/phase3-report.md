# Phase 3 report: testbotpro in-the-wild efficacy study (TJ-809)

Final write-up of the efficacy study (parent TJ-804), reported against the frozen pre-registration
(`PREREGISTRATION.md`) and alongside the synthetic benchmark in this repo. The point of this document
is to report the funnel and the hypotheses as observed, with denominators, and without post-hoc
cherry-picking. A negative or partial result is reported as-is.

Provider/model pinned across all runs: `anthropic` / `claude-opus-4-8`. Reproduction runs: 3. Gate
threshold: 0.8 (the shipped default). Read-only study: no upstream PRs were filed (disclosure is held
pending a separate decision, see "Disclosure status" below).

## Headline

Across a pilot (3 TypeScript libraries, hand-authored intent specs) and two automated sweeps (11 then
23 packages, auto-scaffolded specs), the tool surfaced **2 confirmed novel real bugs**, both missed by
the libraries' own maintained test suites, with **0 false positives surviving human triage**:

1. **radash `trim` does not trim non-space whitespace**, contrary to its JSDoc ("Like the builtin trim
   function"). Found in the pilot from a docs/intent oracle (claim authority 2). Detail: `pilot-log.md`,
   issue TJ-818.
2. **filesize object-output `value` is typed `string` but is a `number` at runtime.** Found in the
   sweep from a type-derived oracle (the `.d.ts` contradicts the runtime). Detail: `pilot-log.md`,
   issue TJ-819.

The thesis claim ("finds real things in real code and stays quiet where the code is solid") held: the
tool was quiet on the rigorous, well-tested functions (remeda `clamp`/`chunk`, radash
`inRange`/`cluster`, and the bulk of the swept packages), and the two findings it did surface are real.

## Funnel with denominators

Reported per phase because the oracle authoring differs (the pilot used hand-authored intent specs;
the sweeps used the auto-scaffolding spec engine at docs authority).

### Phase 1 pilot (hand-authored intent specs)

| metric | value |
|---|---|
| libraries scanned | 3 (radash, remeda, compare-versions); bytes excluded, no types |
| public exports targeted | 6 units |
| candidate findings (failing, reproduced) | 3 |
| findings gated at >= 0.8 | see note on the gate below |
| confirmed real bugs | 1 (radash `trim`) |
| novel (suite missed it) | 1 |
| false positives surviving triage | 0 (1 caught in triage, eliminated by tightening the input domain) |
| PRs filed | 0 (read-only) |

### Phase 2 sweep, run 1 (auto-scaffolded specs, 11 packages)

| metric | value |
|---|---|
| packages listed | 11 |
| packages reachable / scanned | 9 (2 skipped: barrel `.d.ts` entries, since fixed) |
| public exports targeted | auto-discovered exported functions, capped at 5 per package |
| candidate findings | 24 (3 spec-violation, 6 spec-ambiguity, 1 environment, 14 test-wrong) |
| findings gated at >= 0.8 | 0 |
| confirmed real bugs | 1 (filesize types) |
| novel | 1 |
| false positives surviving triage | 0 |
| PRs filed | 0 |

### Phase 2 sweep, run 2 (auto-scaffolded specs, 23 packages, after barrel + spec-engine work)

| metric | value |
|---|---|
| packages listed | 23 |
| packages reachable / scanned | 23 (0 skipped; the barrel work closed the gap) |
| public exports targeted | auto-discovered exported functions, capped at 5 per package |
| candidate findings | 91 (3 spec-violation, 28 spec-ambiguity, 6 environment, 54 test-wrong) |
| findings gated at >= 0.8 | 0 |
| confirmed real bugs | 0 new (filesize reaffirmed via its curried `partial`) |
| novel | 0 new |
| false positives surviving triage | 0 (one borderline 0.53 spec-violation triaged to a non-bug) |
| PRs filed | 0 |

### Combined wild yield

- **2 distinct confirmed novel real bugs** (radash `trim`, filesize types).
- **0 false positives surviving human triage** across all runs.
- **0 PRs filed** (disclosure held).

## The gate, and what it means for H2 (honest caveat)

The pre-registered precision metric is precision-at-gate = confirmed real bugs / findings gated at
confidence >= 0.8. **In the automated sweeps, no auto-scaffolded finding reached 0.8.** That is by
design: the spec engine emits claims at *docs authority*, which caps confidence below the gate
(filesize sat at ~0.42; the eliminated compare-versions false positive at 0.70; the run-2 borderline at
0.53). So in the auto path the gate's denominator is zero, and precision-at-gate is **undefined (0/0),
not measurable** from these runs.

What actually surfaced the real bugs was **human triage of the priority-sorted queue**, not the 0.8
gate. On that proxy, triage precision was effectively perfect (0 false positives survived across every
run), but on a very small confirmed-positive set, so it should not be over-read.

Consequence for H2: the gate, as a CI-blocking filter, never fired on the auto-specs, so it could not
have wasted a developer's time, but it also was not the mechanism that found the bugs. To measure
precision-at-gate honestly we would need oracles authored at authority 1 or 2 (human/standard), which
the pilot used and the sweeps deliberately did not.

## Breakdown by oracle type (H3)

H3 predicted that property and standards-backed oracles produce a materially higher confirmed-bug rate
than inferred docstring/type oracles. The wild data does **not** support H3 as stated, and is better
described as a different finding:

| oracle type | where used | wild confirmed bugs | observed behavior |
|---|---|---|---|
| property (auto, from types) | both sweeps | 0 | on string-typed domains (e.g. semver) produced input-domain *ambiguity* noise, because the type `string` cannot encode "valid semver"; the triage demoted it |
| type-derived (auto, docs authority) | both sweeps | 1 (filesize) | strong at type-vs-runtime contradictions, exactly the filesize finding |
| docs/intent (hand-authored, authority 2) | pilot | 1 (radash trim) | caught a doc/behavior mismatch a pure type oracle cannot see |
| published-standard | not exercised in the wild | n/a | no standards oracle was run; this arm of H3 is untested |

The honest conclusion: **auto-derived oracles plateau on behavioral bugs.** The two confirmed findings
came from a type-derived oracle (a contradiction the types themselves expose) and a human-authored
intent oracle (the radash docs claim). Pure auto property oracles over domain-specific string types
generated ambiguity, not confirmed bugs. New behavioral yield needs richer (human or standard) specs,
which is the motivation for the standards-modules follow-up, not more breadth.

## Hypotheses, as observed

- **H1 (a real novel bug exists): SUPPORTED.** 2 confirmed novel bugs across the studied set.
- **H2 (gate precision worth a human's time): NOT MEASURABLE at the 0.8 gate** in the auto path
  (denominator 0). Triage precision was perfect on a tiny set; reported as a caveat, not a claim.
- **H3 (property/standard > docs oracles): NOT SUPPORTED as stated, refined.** Yield came from a
  type-derived and a human-intent oracle; auto property oracles produced noise on string domains; the
  standards arm was not exercised. The operative limit is auto vs. human/standard authoring, not
  property vs. docs.

## Synthetic benchmark, side-by-side (different measurements)

The synthetic `ts-mini` benchmark and the wild study measure different things and are labeled as such.
The synthetic benchmark measures **recall on planted bugs** in a controlled harness with known ground
truth. The wild study measures **novel-bug yield** in mature third-party code with no ground truth.

| measurement | synthetic ts-mini | wild study |
|---|---|---|
| what is measured | catch rate on injected bugs (known ground truth) | confirmed novel real bugs (no ground truth) |
| planted-bug catch (adversarial / property) | 100% / 100% (13/13) | n/a |
| planted-bug catch (baseline) | 0% | n/a |
| mutation score (adversarial / property) | 95% / 88% | n/a |
| spec-fidelity (adversarial / property / baseline) | 99% / 99% / 62% | n/a |
| confirmed real bugs | n/a (planted, not real) | 2 |
| false positives surviving triage | n/a | 0 |

Reading them together: on planted bugs in a harness designed to be catchable, spec-only adversarial and
property generation catch everything the bug-baked baseline ("keep only passing tests") catches nothing
of. In the wild, against mature code that already passes a maintained suite, the realistic yield is
small (2 confirmed bugs) but real and precise. The gap between 100% synthetic recall and a 2-bug wild
yield is the honest story: planted bugs are, by construction, the bugs a spec catches; real mature code
has had its spec-shaped bugs found already, so what remains is type/runtime contradictions and
doc/behavior mismatches, which is exactly what the wild findings are.

## Disclosure status

Disclosure is **held** by decision (2026-06-15). The two confirmed findings are documented here and in
`pilot-log.md` with minimal repros for a later decision on whether to file upstream issues or PRs.
Per the pre-registration's ethics section: nothing is auto-filed, every disclosure would carry a
human-verified minimal repro, and tests would be disclosed as tool-generated and human-verified.
Neither finding is a security or authorization issue, so neither requires private disclosure.

## Follow-ups (tracked separately)

- **Feed the benchmark corpus:** roll radash `trim` and filesize types into a Defects4J-style real-bug
  section of the benchmark corpus (TJ-809 scope, separate change).
- **Telemetry-tuned confidence priors:** reuse the labeled triage findings to seed priors (deferred
  feature).
- **Standards modules:** the concrete next source of behavioral yield, since auto-derived oracles
  plateaued here.
- **Disclosure decision:** open upstream issues/PRs for TJ-818 / TJ-819, or continue to hold.
