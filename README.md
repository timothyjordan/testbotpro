# testbotpro

**An adversarial testing suite.** A separate pass — optionally on a separate model — that writes
unit and E2E tests from a genuinely *independent perspective*, deliberately probing both what your
code **should** do and what it **should not** do. It exists to catch the bugs nobody thought of
during planning, the ones a same-agent "write code, write tests that pass" loop bakes in instead of
catching.

> Status: early. Building **M0 — the walking skeleton** that proves the core thesis on a benchmark.

## Why this is different

Mainstream LLM test generators write tests against the implementation and **keep only the tests that
pass**. That bakes the author's (possibly buggy) behavior into the test oracle. A 2024 study found
such filtered tools caught **0% of injected bugs** while validating 60–68% of them into the suite as
"correct."

testbotpro inverts that. **The oracle comes from the spec, never from the code under test.** The
test-writer works black-box: it sees the public signatures, types, and a normalized spec — never the
implementation bodies. A test that *fails* is the interesting signal, not garbage to be discarded.

## Core principles

- **Spec-only black-box generation** is the foundation. The test-writer cannot read the implementation.
- **The oracle is never derived from the code under test.** (See above — this is the whole point.)
- **Spec-only generation modes:** example-based adversarial tests, seeded property/metamorphic tests
  (fast-check) whose invariants are structurally incapable of encoding implementation behavior, and
  end-to-end tests against a running app — HTTP-level authorization/negative invariants ("user A
  cannot read user B's data") and UI-observable Playwright tests.
- **A failing test is a candidate bug**, surfaced with its assertion diff and the spec claim it violates.
- **Triage is first-class and staged.** Stage 1 is mechanical: fail-then-explain, reproduction (kill
  flakes), spec-fidelity checks, and broken-test demotion. Stage 2 is a model classifier
  (spec-violation / spec-ambiguity / test-wrong / environment) that sees only spec-side evidence;
  confidence composes reproduction × fidelity × classifier × claim authority, and only reproduced
  spec-violations of high-authority claims can block a CI gate.
- **Prove it on a benchmark.** Every claim is measured on known-buggy code: bug-catch rate,
  noise/precision, and spec-fidelity. A mutation mode (`benchmark --mutation`) generates many
  labeled mutants per source (Stryker by default, a zero-dependency built-in engine as a fallback)
  and reports the suite's mutation score, so the leaderboard rests on a large labeled set rather than
  a handful of hand-authored bugs.

## Development

Requires Node ≥ 22 and pnpm.

```bash
pnpm install
pnpm test:unit      # the tool's own unit tests
pnpm typecheck
pnpm lint
pnpm benchmark      # the adversarial-vs-baseline thesis demo (needs ANTHROPIC_API_KEY)
```

## License

Apache-2.0, with an all-permissive dependency graph. Mutation testing (a later milestone) will use
Stryker (Apache-2.0) by default. Engines are pluggable through a generic interface, so you can point
testbotpro at any engine you install yourself; testbotpro never bundles a copyleft-licensed tool.
