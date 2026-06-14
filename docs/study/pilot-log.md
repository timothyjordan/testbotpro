# Efficacy study pilot log (TJ-807)

Phase 1 of the efficacy study (parent TJ-804). Running testbotpro against real OSS libraries to test
the thesis in the wild: does it find real bugs a maintained suite missed? **Read-only pilot: no PRs.**
Confirmed findings are recorded here for a later disclosure decision.

## Method (frozen for this pilot)

- Provider/model pinned: `anthropic` / `claude-opus-4-8`. Modes: `adversarial,property`. Reproduction: 3.
- Selection rule: small, pure, deterministic, permissively licensed libraries with a maintained test
  suite. **TypeScript source required** (see Friction below).
- Oracle: specs authored from intent (README, JSDoc, the relevant standard, declared types), never the
  implementation body. The spec engine (`testbotpro spec`) scaffolds the contract; claims are augmented
  property-first.
- A finding counts as a **confirmed bug** only if a minimal repro shows the implementation violating a
  documented contract or a self-evident invariant, AND the library's existing test suite does not
  already cover it (novelty). Undocumented-but-defensible behavior is recorded as spec-ambiguity.

## Funnel (running)

| library | unit | candidates | confirmed novel | false positive | notes |
|---|---|---|---|---|---|
| compare-versions 6.1.1 | compareVersions | 1 | 0 | 1 (then 0) | FP eliminated by tightening the spec's input domain |
| radash 12.1.1 | trim | 2 | **1** | 0 | + 1 spec-ambiguity (empty char set), correctly classified |
| radash 12.1.1 | inRange | 0 | 0 | 0 | clean (overloaded boundary fn) |
| radash 12.1.1 | cluster | 0 | 0 | 0 | clean |
| remeda 2.0.0 | clamp | 0 | 0 | 0 | clean (optional min/max bounds) |
| remeda 2.0.0 | chunk | 0 | 0 | 0 | clean |
| bytes 3.1.2 | (n/a) | - | - | - | swapped: pure JS, no types (see Friction) |

**Totals:** 3 libraries, 6 units tested, **1 confirmed novel finding**, 0 surviving false positives
(1 false positive caught in triage and eliminated by tightening the spec). SHAs:
remeda `53d22a60dcd1f854a6d7d7498715ba6f4f56473f`.

## Confirmed findings

### radash `trim` does not trim non-space whitespace, contrary to its docs
- **Library:** radash 12.1.1 (MIT), SHA `4cab1900d08e0997abc4f17aec3cbfe18958d766`, `src/string.ts`.
- **Documented contract (JSDoc):** "Trims all prefix and suffix characters from the given string. Like
  the builtin trim function but accepts other characters you would like to trim."
- **Actual behavior:** the default `charsToTrim` is a single space `' '`, so only U+0020 is trimmed.
  Tabs, newlines, and other whitespace are left in place.
- **Minimal repro:**
  ```ts
  import { trim } from 'radash'
  trim('\thello\t')      // => '\thello\t'  (built-in: 'hello')
  trim('\t\nhello\n\t')  // => '\t\nhello\n\t'
  trim('  hello  ')      // => 'hello'      (spaces only)
  ```
- **Novelty:** radash's own `src/tests/string.test.ts` does not cover tab/newline trimming.
- **Assessment:** a real documentation/behavior mismatch the maintained suite misses. Resolvable as
  either a code fix (default to all whitespace, like the builtin) or a docs fix. Low severity, not
  security. Found by an adversarial example test (claim authority 2). Read-only pilot: not yet disclosed.

## Friction (informs the wild harness, TJ-806)

- **Pure-JS libraries (no TS source / no shipped `.d.ts`) do not work with the current unit path.**
  `bytes` (and the classic `ms`, `slugify`, etc.) ship `index.js` with no types. The unit path runs the
  TS declaration emitter on the impl to build the façade, which needs TS source (or `allowJs` + a
  `.d.ts`). It also assumes a single file is both the type source and the runtime; split `.js`+`.d.ts`
  packages break that. TJ-806 (wild harness) must add: façade-from-`.d.ts`, `allowJs`, or a hand-injected
  contract, decoupled from the runtime entry used at judge time.

## Lessons

- **Spec input-domain precision is the main false-positive lever.** compare-versions surfaced a
  build-metadata "spec-violation" (confidence 0.70) that was a false positive: the property generalized
  to invalid inputs like `"0+build"` that the library correctly throws on. Adding an explicit
  input-domain constraint to the spec eliminated it (0 candidates on re-run). The 0.70 confidence kept
  it below the 0.8 gate, so it would never have blocked CI; it only cost a human triage.
- **The triage classifier mostly works.** It correctly demoted out-of-domain properties to
  `test-wrong` and split a genuine ambiguity (empty char set) from the real violation.
- **Comparator detection is a layer-2 gap.** The spec engine did not propose comparator laws for
  `compareVersions` because it returns `-1 | 0 | 1` (not `number`) and the name is not in the catalog.

## Decision

Across 3 TypeScript libraries and 6 units, the pilot produced **1 confirmed novel finding** (radash
`trim`), with **0 surviving false positives** after spec tightening and clean (no-noise) runs on the
mature, well-tested functions (remeda `clamp`/`chunk`, radash `inRange`/`cluster`). The end-to-end
mechanism is validated in the wild and the precision holds on rigorous code. This supports the thesis
direction: the tool finds real things in real code and stays quiet where the code is solid.

Next decisions for the user:
- **Disclosure** (TJ-809): whether to open a PR / issue for the radash `trim` doc/behavior mismatch.
- **Phase 2 scale** (TJ-808): worth doing, but gated on building the wild harness (TJ-806) so pure-JS
  and split `.js`+`.d.ts` libraries are reachable (most of npm's classic small libs).
- **Spec engine layer 2:** the comparator-law gap (and richer input-domain hints to cut false
  positives) are concrete, motivated improvements now.

No PRs filed in the pilot.
