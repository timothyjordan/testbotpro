# Study track: OSS codebases primarily written by AI (TJ-874)

A new track of the efficacy study (parent TJ-804). The original study (Phases 1 to 3) deliberately
targeted mature, human-authored libraries. This track points the same machine at the opposite profile:
open-source projects that were primarily written by AI.

**Status: DRAFT.** This track is registered as a dated amendment to the frozen pre-registration
(`PREREGISTRATION.md`, section 11) *before* any AI-authored project is scanned. Unlike the original
protocol (which was frozen after its runs), this track is pre-registered the proper way: methodology
first, scan second.

## Thesis

AI coding agents are weak at testing their own output: they under-test relative to the complexity they
generate, skew toward happy-path assertions, and rarely probe the adversarial edges. So OSS projects
that are primarily AI-authored should carry more uncaught defects per unit of surface area than mature
human-authored libraries. That makes them a high-yield target for spec-only adversarial generation,
which is exactly the gap testbotpro is built to fill.

## Hypothesis

- **H-AI (primary).** The confirmed-novel-bug rate per scanned project (real bugs the project's own
  test suite missed) is materially higher on primarily-AI-authored projects than on the human-authored
  baseline reported in `phase3-report.md`.
- **H-AI-2 (mechanism, secondary).** On AI-authored projects, behavioral bugs (not just type/runtime
  mismatches) surface from property and standards oracles, because the under-tested surface leaves more
  reachable behavioral defects than the rigorous human-authored set did.

A negative result is publishable: if AI-authored projects yield no more than the human baseline, that
is reported as-is and is itself an interesting finding.

## The crux: sourcing and verifying "primarily AI-authored"

There is no label on npm or GitHub that says "written by AI," so the binding methodological problem is
identifying AI-authored projects credibly, not just plausibly. We borrow the study's own
oracle-authority idea: every authorship claim is recorded with the signal it rests on and an authority
level, and only high-authority signals qualify a project.

### Authorship signals, by authority

| Tier | Signal | Authority | Role |
|---|---|---|---|
| A | AI co-author trailers in commit history (`Co-Authored-By: Claude <noreply@anthropic.com>`, Cursor / GitHub Copilot agent trailers), measured as a fraction of commits | Strong, machine-checkable | Qualifying. Records the share of commits with an AI trailer. |
| A | Repo is the published output of a known AI app-builder (v0, bolt.new, Lovable, etc.) with a verifiable provenance marker | Strong | Qualifying. |
| B | Explicit author disclosure in README / docs / package metadata ("built with Claude Code / Cursor / Copilot") | Medium | Qualifying with manual confirmation. |
| C | Heuristic patterns: a single large initial commit, very high LOC-per-commit, uniform AI-style commit messages, boilerplate-heavy structure, thin or absent tests relative to surface area | Weak | Ranking only. Never sufficient alone. |

### Selection rule (frozen for this track)

A project qualifies as "primarily AI-authored" only if **both** hold:

1. It meets at least one **Tier A or Tier B** signal. Tier C signals only rank candidates for review;
   they never qualify a project on their own.
2. A brief **manual confirmation** records the concrete evidence (commit SHA carrying the trailer, the
   README line, the builder provenance) and assigns an authorship-authority level.

The default bar is "a majority of substantive commits carry an AI trailer, OR an explicit Tier A/B
disclosure, confirmed by hand." This is deliberately strict-but-practical: strict enough that the
claim survives scrutiny in a write-up, practical enough to assemble a real candidate list. (This is
the main dial the reviewer can turn: loosen toward Tier C for a faster, less defensible list, or
tighten the trailer fraction for a smaller, more defensible one.)

### Scope (keep the harness and the comparison honest)

To reuse the existing harness (`study/sweep.mts`) unchanged and keep the comparison apples-to-apples
with the human-authored baseline, this track stays within the harness's reach:

- npm-published packages with type declarations (so the façade builds) and a runtime entry.
- Two arms by test-suite presence:
  - **Arm 1, has-suite:** the project ships an existing test suite. "Novel" (suite-missed) is
    measurable here, so this arm is the direct comparison to the human baseline.
  - **Arm 2, no-suite:** the project ships little or no tests. Novelty is trivial (everything is
    suite-missed), so this arm reports raw confirmed-bug yield, not a novelty rate, and is reported
    separately rather than folded into the headline comparison.

Known limitation and selection bias: AI-authored code that survives all the way to "npm package with
type declarations" is not representative of AI output as a whole (most AI-authored code is apps, not
typed libraries). Whole-app / non-npm repos are a v2 of this track and need new harness glue (no
installed-package entry, no `.d.ts`); they are out of scope here and noted as such.

## Procedure (unchanged from the frozen protocol)

Identical to `PREREGISTRATION.md` section 5: install the pinned version in isolation, build the façade
from type declarations, assemble a property-first contract bundle, generate via the clean-subagent
path, judge with N = 3 reproduction runs, classify and gate at 0.8, human-triage every gated finding
into real-bug / spec-ambiguity / test-wrong / environment, and disclose confirmed bugs responsibly
(security/authorization findings privately). Only the selection rule changes; the oracle rule, the
gate, the reproduction count, the triage, and the ethics are all inherited so the two tracks stay
comparable.

Mechanically: a new `study/ai-packages.json` (the frozen AI-authored candidate list, names + pinned
versions + recorded authorship evidence) feeds the same `sweep.mts`.

## Analysis and comparison

- Report the same full funnel with denominators as the original study, for Arm 1 and Arm 2 separately.
- Headline: confirmed-novel-bug rate per project for Arm 1 (has-suite) vs the human-authored baseline
  in `phase3-report.md`.
- Report the confirmed-bug rate by oracle type (property / standard / docs / type), to test H-AI-2.
- This is an observational comparison, not a controlled experiment. State the confounders plainly:
  the two sets differ in domain, maturity, and popularity, not only in authorship. A stretch goal is
  to domain-match the AI candidates to the human set to reduce confounding; absent that, the
  comparison is suggestive, not causal.

## Risks and honesty

1. **Authorship verification is probabilistic.** Trailers can be stripped, squashed, or added
   inconsistently; disclosures can be aspirational. Mitigated by recording per-project evidence and an
   authority level, and by requiring Tier A/B plus manual confirmation.
2. **Selection bias** (noted above): typed, npm-published AI libraries are a non-representative slice.
   Reported as a limitation, not hidden.
3. **Small N.** The qualifying set may be small; this track is exploratory and reported as such until
   the N supports more.
4. **Maintainer goodwill and disclosure ethics** are unchanged from the frozen protocol: quality over
   quantity, human-verified minimal repros, private disclosure for security/authorization.

## Phased plan (this track)

| Step | What | Gate |
|---|---|---|
| 1 | This methodology doc + pre-registration amendment (TJ-874) | Registered before any AI-authored scan |
| 2 | Sourcing: assemble + verify `study/ai-packages.json` (Tier A/B + manual confirmation) | Candidate list with recorded evidence, frozen |
| 3 | Run the existing sweep over the AI list (keyed), triage findings | Funnel produced, Arms 1 and 2 separated |
| 4 | Write-up: side-by-side yield vs the human baseline, honest confounders | Comparison reported as observed |

## Open decisions for the reviewer

- **Strictness dial:** the default qualifying bar is Tier A/B plus manual confirmation. Loosen or
  tighten?
- **Trailer fraction:** what share of substantive commits carrying an AI trailer counts as "primarily"
  AI-authored (default: a majority)?
- **Scope:** keep to typed npm libraries (comparable, harness works as-is), or invest in the v2 glue to
  reach whole AI-authored apps?
