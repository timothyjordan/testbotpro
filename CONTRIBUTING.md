# Contributing to testbotpro

Thank you for contributing to `testbotpro`. This guide covers local development, core architectural invariants, and how to add a new language adapter for unit and property testing.

## Local setup and checks

Requirements: Node.js 22+ and `pnpm`.

```bash
pnpm install
pnpm lint
pnpm typecheck
pnpm test:unit
```

If you edit files under `site/`, also run:

```bash
pnpm site:agents
pnpm site:agents:check
pnpm check:agent-readability
```

Run the CLI from source with `pnpm exec tsx src/cli.ts <command>`.

## Core invariants

Every contribution must preserve three architectural rules:

1. **The oracle never comes from the code under test.** The test writer may only see the spec and a body-stripped public façade (signatures, types, docstrings). Implementation bodies must never appear in planned requests or failure diagnostics.
2. **Keyless by default.** `spec`, `plan`, `requests`, `judge` (including mechanical triage), `classify --list`, `report`, `catches`, `capabilities`, `install`, and `skill` run deterministically without any model API key. Only `generate`, `classify` (without `--list`), `run`, and `benchmark` call an external model API.
3. **Apache-2.0 only.** Do not import, bundle, name, or recommend copyleft-licensed tools or dependencies.

## Adding a new language adapter

End-to-end modes (`e2e-http`, `e2e-browser`, `e2e-cli`) are already language-agnostic because they drive any running HTTP server or CLI binary.

Unit and property testing (`adversarial`, `property`) are dispatched through the `LanguageAdapter` interface in [`src/languages/types.ts`](src/languages/types.ts). Adding a new language does not require changing `plan`, `judge`, or `triage` internals.

### Step 1: implement `LanguageAdapter`

Create `src/languages/<language>.ts` (see [`src/languages/typescript.ts`](src/languages/typescript.ts) as the reference implementation) and implement:

- `id`: stable lowercase identifier (for example `'python'`, `'go'`, `'rust'`).
- `extensions`: handled source/stub extensions with leading dots (for example `['.py', '.pyi']`). Compound extensions (such as `.d.ts`) are matched before shorter suffixes.
- `testFileExtension`: generated test filename suffix (for example `'_test.py'`, `'_test.go'`).
- `codeFenceLang`: Markdown code-fence tag used in prompts (for example `'python'`, `'go'`).
- `subjectSpecifier`: module/import specifier the generated test uses to reach the subject without knowing its real path on disk.
- `generateFacade(sourcePath)`: returns only public signatures, type annotations, and docstrings with **every implementation body stripped**. Throw an error if a safe façade cannot be built.
- `runUnitTest(opts)`: mounts the real implementation at runtime in an isolated temp directory, runs the generated test file with the language's native runner (for example `pytest`, `go test -json`, `cargo test`), and normalizes the outcome into `TestRunResult` (`{ ran, error?, cases }`).
- `lintBarrier(input)`: statically detects imports, dynamic loads, or filesystem reads in generated tests that bypass `allowedSpecifier` to read `subjectPath` directly.
- `extractTestBlocks(testCode)`: splits a test file into per-case `TestBlock` entries for per-test spec-fidelity linting (returning `[]` falls back cleanly to file-level fidelity).
- `classifyFailure?(failureMessage)`: optional classifier returning `'environment'` (missing dependency / import error) or `'test-wrong'` (broken test harness/matcher) so mechanical triage demotes harness errors instead of reporting false bugs.
- `loadSystemPrompt(mode)` and `buildClosingInstruction(mode)`: return the language-specific prompts for `'adversarial'`, `'property'`, and `'baseline'`.
- `lintTestHygiene?(testCode)`: optional warnings (for example, unseeded property tests).

### Step 2: add prompts

Add system prompt files under `prompts/` (for example `prompts/python-adversarial-spec-only.md` and `prompts/python-property-spec-only.md`) targeting the ecosystem's idiomatic unit and property testing libraries (such as `pytest` + `Hypothesis`, `go test` + `rapid`, or Rust `#[test]` + `proptest`).

### Step 3: register the adapter

Register your adapter in [`src/languages/registry.ts`](src/languages/registry.ts) (using `registerLanguageAdapter` or adding it to the built-in `adapters` map) and export it from [`src/languages/index.ts`](src/languages/index.ts).

### Step 4: pass the adapter conformance suite

Create `test/language-adapter-<language>.test.ts` and call `runLanguageAdapterContractTests(...)` from [`test/helpers/languageAdapterContract.ts`](test/helpers/languageAdapterContract.ts). The conformance suite verifies:

1. `generateFacade` exposes the public unit name and never leaks a body sentinel string.
2. `runUnitTest` passes on a valid spec test and reports failures without leaking the body sentinel.
3. `lintBarrier` accepts clean subject imports and flags direct path/file-read bypasses.
4. `extractTestBlocks` extracts expected test case names.

If the language runtime is not guaranteed on every contributor machine, probe for the runtime binary and gate the suite cleanly with `describe.skipIf(...)`, and document the CI setup in your PR.

### Step 5: optional follow-ups

These are not required to land a language adapter:

- **Spec scaffolding:** `src/spec/scaffold.ts` and `src/spec/extract.ts` (for `testbotpro spec` draft generation).
- **Mutation benchmarking:** a `MutationEngine` implementation under `src/mutation/` for `benchmark --mutation`.

### Step 6: update documentation

When a new language adapter is ready to ship:

- Update the compatibility sections and tables in `README.md`, `site/index.html`, `site/index.md`, `site/getting-started.html`, `site/getting-started.md`, `site/how-it-works.html`, `site/how-it-works.md`, `skills/testbotpro/SKILL.md`, and `.agents/skills/testbotpro/SKILL.md`.
- Run `pnpm site:agents` and confirm `pnpm site:agents:check` and `pnpm check:agent-readability` pass.

## Issues and discussions

- Use [GitHub Issues](https://github.com/timothyjordan/testbotpro/issues) for bug reports, feature proposals, and new language adapter plans.
- Use [GitHub Discussions](https://github.com/timothyjordan/testbotpro/discussions) for usage questions, ideas, and early design feedback (see [`SUPPORT.md`](SUPPORT.md)).
- References to Linear in [`AGENTS.md`](AGENTS.md) are for internal maintainer tracking only. External contributors do not need Linear access.
- For governance, decision-making, and the path to area or language-adapter maintainership, see [`GOVERNANCE.md`](GOVERNANCE.md). All participation is covered by [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).

## Licensing

By submitting a contribution, you agree that it is licensed under the Apache License, Version 2.0, as defined in Section 5 of [`LICENSE`](LICENSE) (inbound equals outbound; no CLA is required). All code and dependencies must remain Apache-2.0 compatible.

## AI-assisted contributions

Using AI coding agents to help draft code, tests, or documentation is welcome, provided you:

- Disclose AI assistance in the PR description.
- Review and understand every line in your diff before opening the PR.
- Run the local checks (`pnpm lint`, `pnpm typecheck`, `pnpm test:unit`) yourself and confirm they pass.
- Preserve the black-box oracle barrier (never generate tests from implementation bodies).

## Pull request checklist

- Branch from `main` (never commit directly to `main`).
- Use [Conventional Commits](https://www.conventionalcommits.org/) for your PR title (for example `feat(languages): add python adapter`, `fix(triage): handle empty stderr`, `docs: clarify install steps`). PRs are squash-merged into `main`, and `release-please` computes version bumps and [`CHANGELOG.md`](CHANGELOG.md) entries from squash commit titles.
- Keep commits atomic and descriptive while iterating.
- Confirm `pnpm lint`, `pnpm typecheck`, and `pnpm test:unit` all pass before opening a PR (and `pnpm site:agents:check` plus `pnpm check:agent-readability` if you edited `site/`).

