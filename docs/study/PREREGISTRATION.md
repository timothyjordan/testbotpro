# Pre-registration: testbotpro in-the-wild efficacy study

**Status: DRAFT.** This document is finalized and frozen under TJ-805 before any project is scanned.
Once frozen, it is not edited; changes are recorded as dated amendments in the Amendments section. The
point of pre-registration is to fix the methodology in advance so results cannot be cherry-picked
after the fact.

- Draft authored: 2026-06-11
- Frozen on: TBD (TJ-805)
- Tooling version under test: TBD (record the testbotpro git SHA at freeze time)
- Generation provider/model: pinned and recorded (default `anthropic` / `claude-opus-4-8`)

## 1. Hypotheses

- **H1 (primary).** Property-first, spec-only adversarial generation finds at least one real, novel
  bug (one the project's existing maintained test suite did not catch) across the studied projects.
- **H2 (precision).** Among findings the tool gates at confidence >= 0.8, the fraction that are
  confirmed real bugs is high enough to be worth a human's review time (target precision stated below).
- **H3 (mechanism).** Property and standards-backed oracles produce a materially higher confirmed-bug
  rate than inferred docstring/type oracles.

A negative result is a publishable result. If the funnel yields zero confirmed novel bugs across the
pre-committed project set, that is reported as-is.

## 2. Design

Observational bug-finding study with a fixed pipeline and a frozen project-selection rule. No control
group of competing tools in the first study (a tool comparison is explicitly out of scope here and
deferred). The synthetic benchmark in this repo is the internal reference point.

## 3. Project selection rule (frozen before scanning)

Projects are chosen by a mechanical rule, not by browsing for likely-buggy code:

- Language: JavaScript/TypeScript, published to npm, with type declarations available.
- Character: pure and deterministic. Primary domains: parsers/serializers, encoding/decoding,
  math/units, string/path/collection utilities, validation/schema.
- Has an existing, maintained test suite (so "bugs the suite missed" is meaningful).
- Permissively licensed; accepts external contributions (visible CONTRIBUTING or recent merged
  outside PRs).
- Excluded: network/filesystem/timing-heavy code, UI, framework glue, native addons, and any library
  whose correctness is subjective.

The exact candidate list (names, versions, git SHAs) is committed at freeze time. Versions are pinned.

## 4. Oracle rule (frozen)

- Oracle priority: property/metamorphic first, published-standard second, inferred docs/types only as a
  last resort and flagged as low authority.
- Every invariant used is recorded with its provenance (which type, doc line, or standard clause it
  came from) and its authority level.
- Independence: the generating subagent receives only the façade (public signatures/types) plus the
  property prompt, never the implementation. Whoever authors the invariant list does so from
  types/docs/standards only and does not read the implementation first.

## 5. Procedure (per project)

1. Install the pinned package version in an isolated sandbox.
2. Build the façade from the package's type declarations / public exports.
3. Assemble the property contract bundle from types + README + any applicable standard, with
   provenance.
4. Generate tests in property mode (and standards-backed example mode where a standard applies) via the
   clean-subagent path.
5. Judge: run generated tests against the installed package, N = 3 reproduction runs; demote flakes.
6. Classify and compose confidence; gate at 0.8.
7. Human triage of every gated finding into exactly one of: real bug, spec-ambiguity, test-wrong,
   environment.
8. For confirmed real bugs only: minimal reproduction, then a PR (or private disclosure for
   security/authorization issues), following the project's contribution guidelines.

Nothing is auto-filed. Every PR has a human-verified, minimal reproduction.

## 6. Outcomes and metrics

Primary outcome: count of confirmed, novel real bugs (bugs the project's existing suite missed).

The full funnel is reported with denominators:

- projects scanned
- public exports targeted
- tests generated
- candidate findings (failing, reproduced)
- gated findings (>= 0.8)
- human-confirmed real bugs
- novel bugs (subset the existing suite missed)
- PRs filed
- PRs merged / privately disclosed and acknowledged

Secondary metrics:

- Precision at the gate = confirmed real bugs / gated findings.
- Confirmed-bug rate by oracle type (property vs standard vs docs).
- Cost: dollars/bug and human-hours/bug.

## 7. Analysis plan

- Report the funnel and metrics as observed; no post-hoc exclusion of projects from the frozen list.
- A finding counts as a "bug" only if it violates a published standard or a self-evident invariant, OR
  the maintainer accepts it as a bug. Undocumented-but-defensible behavior is recorded as
  spec-ambiguity, not a bug.
- "Novel" requires checking the project's existing test suite does not already cover the case.
- Report the synthetic benchmark numbers (planted-bug catch rate) next to the wild yield, clearly
  labeled as different measurements.

## 8. Ethics and disclosure (frozen)

- Quality over quantity; do not flood maintainers.
- Security/authorization findings: private disclosure only, following the project's security policy;
  never a public issue or PR.
- Disclose that tests were tool-generated and human-verified.
- Respect licenses and contribution terms; only public source is read.
- Consider opt-in partner projects for the pilot.

## 9. What would falsify or weaken the thesis

- Zero confirmed novel bugs across the frozen project set (H1 fails).
- Gate precision below the pre-committed target, meaning the tool wastes more triage time than it saves
  (H2 fails).
- No difference in confirmed-bug rate between property/standard and docstring oracles (H3 fails).

## 10. Pre-committed targets (fill at freeze)

- Number of projects in the pilot: TBD (about 5).
- Gate threshold: 0.8 (the shipped default).
- Reproduction runs: 3.
- Minimum precision-at-gate to call H2 supported: TBD (state a number before scanning).
- Provider/model and testbotpro SHA: TBD.

## 11. Amendments

Dated, append-only. Any change to selection, oracle, gate, or analysis after freezing is logged here
with the date and reason. Amendments made after results are seen are flagged as such.
