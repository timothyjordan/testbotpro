# Language Adapter Architecture and Contributor Guide Design

## Intent and Why

Today, `testbotpro` supports TypeScript and JavaScript for unit and property testing, but the language-specific logic is wired directly into six separate modules:

- [`src/sandbox/facade.ts`](../../../src/sandbox/facade.ts) (TypeScript declaration emitter)
- [`src/sandbox/execute.ts`](../../../src/sandbox/execute.ts) (Vitest config + `@subject` alias)
- [`src/triage/importLint.ts`](../../../src/triage/importLint.ts) (TypeScript AST import and `fs` barrier lint)
- [`src/triage/mechanical.ts`](../../../src/triage/mechanical.ts) (TypeScript AST `it()`/`test()` block extraction and JS/Vitest error matching)
- [`src/generate/prompts.ts`](../../../src/generate/prompts.ts) and `prompts/` (Vitest, `fast-check`, and `ts` fence prompts)
- [`src/spec/extract.ts`](../../../src/spec/extract.ts) / [`src/spec/scaffold.ts`](../../../src/spec/scaffold.ts) (optional `.d.ts` signature extraction)

There is also no `CONTRIBUTING.md` in the repository explaining how the architecture works or how an open-source contributor can add a new language without breaking the black-box invariant.

This design extracts a clean, in-tree `LanguageAdapter` boundary, migrates the existing TS/JS implementation into the reference adapter with zero behavior change, adds a reusable adapter conformance test suite, and documents the exact contributor path in `CONTRIBUTING.md`.

## Goals, Non-Goals, and Anti-Goals

**Goals:**
- Define a minimal, strongly typed `LanguageAdapter` interface under `src/languages/` covering the four core unit/property responsibilities: façade generation, sandboxed test execution, barrier lint + mechanical triage hooks, and prompt rendering/metadata.
- Refactor existing TS/JS unit/property logic into `src/languages/typescript.ts` as the default reference adapter, registered in `src/languages/registry.ts`.
- Wire `plan`, `judge`, `generate`, and `triage` to dispatch unit/property work through the resolved `LanguageAdapter` while preserving 100% of existing TS/JS behavior and public exports.
- Provide a shared conformance test helper (`test/helpers/languageAdapterContract.ts`) that any future language adapter PR can run to verify the black-box barrier, pass/fail execution, and barrier-bypass detection.
- Create a clear root `CONTRIBUTING.md` explaining how to develop locally, the black-box invariant, the Apache-2.0 / no-copyleft rule, and a step-by-step checklist for adding a new language adapter.

**Non-Goals:**
- Implementing a second language adapter (Python is Track 3, tracked in its own backlog epic).
- Building an external dynamically loaded npm plugin system (`testbotpro-lang-*`).
- Requiring every language adapter to implement spec scaffolding (`scaffold`) or mutation testing (`src/mutation/`). Those stay optional capabilities.
- Changing E2E execution (`e2e-http`, `e2e-browser`, `e2e-cli`), which is already language-agnostic for the target app/CLI.

**Anti-Goals:**
- Weakening or altering the TypeScript body-stripped façade barrier in `src/sandbox/facade.ts`.
- Breaking any existing CLI flags, manifest formats, or exported module functions used by existing tests.
- Over-abstracting speculative hooks that no second language has validated yet.

## Constraints

- License is Apache-2.0; `CONTRIBUTING.md` must explicitly state that language adapters must not depend on or recommend copyleft-licensed tools.
- `MANIFEST_VERSION` compatibility: adding an optional `language?: string` field on `UnitTargetInput` and `UnitEntry` / `GenerationRequestFile` must default to `'typescript'` when omitted so existing manifests and `targets.json` files continue to work untouched.
- All existing unit, property, triage, and E2E tests must pass without modification.

## Approaches Considered

- **Approach 2A (Chosen): In-tree `LanguageAdapter` interface + TS/JS reference adapter + conformance test suite + `CONTRIBUTING.md`.**
  Define a focused `LanguageAdapter` interface in `src/languages/`, move TS/JS wiring behind `src/languages/typescript.ts`, resolve adapters by file extension or explicit `language` field in `src/languages/registry.ts`, add a reusable conformance test suite, and write `CONTRIBUTING.md`.
  *Why:* A contributor can add a new language by adding one adapter module, its prompt files, one registry line, and one conformance test file, without modifying `plan`, `judge`, or `triage` internals.
- **Approach 2B (Rejected): External npm plugin protocol (`testbotpro-lang-*`).**
  *Why:* Premature before a second in-tree language exists; adds plugin discovery, versioning, and security complexity with no current demand.

## Concrete Design

### 1. `LanguageAdapter` Interface (`src/languages/types.ts`)

```ts
export interface LanguageAdapter {
  /** Stable identifier, e.g. 'typescript', 'python', 'go'. */
  readonly id: string;
  /** File extensions handled by this adapter (lowercase, leading dot), e.g. ['.ts', '.tsx', '.js']. */
  readonly extensions: readonly string[];
  /** File extension for generated unit/property test files, e.g. '.test.ts' or '_test.py'. */
  readonly testFileExtension: string;
  /** Markdown code-fence language tag for façades and generated tests, e.g. 'ts', 'py'. */
  readonly codeFenceLang: string;
  /** Default module/import specifier the test uses to reach the subject, e.g. '@subject'. */
  readonly subjectSpecifier: string;

  /**
   * Build the black-box façade (public signatures, types, docstrings, zero
   * implementation bodies). Must throw if a façade cannot be safely built.
   */
  generateFacade(sourcePath: string): string;

  /**
   * Execute a generated test file against the real implementation in an
   * isolated process/temp directory and return normalized pass/fail results.
   */
  runUnitTest(opts: RunGeneratedTestOptions): Promise<TestRunResult>;

  /**
   * Static barrier lint: detect imports, dynamic loads, or filesystem reads in
   * `testCode` that bypass `allowedSpecifier` to read the implementation.
   */
  lintBarrier(input: ImportLintInput): ImportViolation[];

  /**
   * Split `testCode` into per-case blocks for spec-fidelity attribution.
   * Returning an empty array falls back to file-level fidelity.
   */
  extractTestBlocks(testCode: string): TestBlock[];

  /**
   * Classify runner-specific failure messages so mechanical triage can demote
   * broken test harness/import errors vs. subject bugs.
   */
  classifyFailure?(failureMessage: string | undefined): 'environment' | 'test-wrong' | undefined;

  /**
   * Load the system prompt and closing instruction for unit/property modes
   * (`adversarial`, `property`, `baseline`).
   */
  loadSystemPrompt(mode: 'adversarial' | 'property' | 'baseline'): string;
  buildClosingInstruction(mode: 'adversarial' | 'property' | 'baseline'): string;

  /**
   * Optional language-specific test hygiene notes (for example, checking that
   * property tests pass a deterministic seed).
   */
  lintTestHygiene?(testCode: string): string[];
}
```

### 2. Adapter Registry (`src/languages/registry.ts`)

- Holds registered adapters (initially `[typescriptAdapter]`).
- `getLanguageAdapter(id: string): LanguageAdapter` (throws a clear error listing supported languages if unknown).
- `resolveLanguageAdapter(opts: { language?: string; filePath?: string }): LanguageAdapter`:
  1. If `opts.language` is set, return `getLanguageAdapter(opts.language)`.
  2. If `opts.filePath` is set, match by extension (checking `.d.ts` / `.d.mts` / `.d.cts` before single-dot extensions).
  3. If an extension is unrecognized, throw a helpful error naming the file extension, listing currently supported unit/property languages, and noting that E2E modes (`e2e-http`, `e2e-browser`, `e2e-cli`) work with any language.
- `listLanguageAdapters(): readonly LanguageAdapter[]` for CLI help, diagnostics, and tests.

### 3. TypeScript/JavaScript Reference Adapter (`src/languages/typescript.ts`)

- Wraps the existing modules without duplicating or weakening them:
  - `generateFacade` delegates to `src/sandbox/facade.ts`.
  - `runUnitTest` delegates to `runGeneratedTest` in `src/sandbox/execute.ts`.
  - `lintBarrier` delegates to `importBarrierLint` in `src/triage/importLint.ts`.
  - `extractTestBlocks` and `classifyFailure` delegate to `src/triage/mechanical.ts`.
  - `loadSystemPrompt` / `buildClosingInstruction` delegate to the existing `prompts/*.md` files.
  - `lintTestHygiene` wraps the existing `seedLint` check from `src/pipeline/judge.ts`.
- All existing exports (`generateFacade`, `runGeneratedTest`, `importBarrierLint`, `triage`, etc.) stay exported in place so no existing callers or tests break.

### 4. Pipeline Integration

- **`src/pipeline/types.ts`:** Add optional `language?: string` to `UnitTargetInput`, `UnitEntry`, and `GenerationRequestFile` (defaults to `'typescript'` when absent for backwards compatibility).
- **`src/pipeline/plan.ts`:** For unit targets, resolve the adapter via `resolveLanguageAdapter({ language: t.language, filePath: t.types ?? t.impl })`, call `adapter.generateFacade(...)`, record `language: adapter.id` on `UnitEntry` and `GenerationRequestFile`, and name the planned `testPath` using `adapter.testFileExtension` (preserving `.test.ts` for TypeScript).
- **`src/generate/prompts.ts`:** Accept an optional `language` on `GenerationRequest` (default `'typescript'`); use the adapter's `loadSystemPrompt`, `codeFenceLang`, `subjectSpecifier`, and `buildClosingInstruction` for unit/property modes while leaving E2E modes unchanged.
- **`src/generate/extract.ts`:** Generalize `extractTestCode` so fenced blocks match any language tag (e.g. `python`, `go`, `rust`, `ts`, `js`) instead of hardcoding `ts|typescript|js|javascript`.
- **`src/pipeline/judge.ts`:** For unit targets, resolve the adapter from `u.language ?? 'typescript'` and call `adapter.runUnitTest(...)`, `adapter.lintBarrier(...)`, `adapter.lintTestHygiene?.(...)`, and pass `adapter.extractTestBlocks` / `adapter.classifyFailure` into `triage(...)`. For E2E targets, continue using the existing TypeScript E2E executors and `importBarrierLint`.
- **`src/triage/mechanical.ts`:** Accept optional `extractBlocks` and `classifyFailure` callbacks in `TriageInput` (defaulting to the existing TS/Vitest implementations).

### 5. Adapter Conformance Test Suite (`test/helpers/languageAdapterContract.ts`)

Export `runLanguageAdapterContractTests(name, getAdapter, fixture)` that tests any `LanguageAdapter` against four invariants:
1. **Façade black-box invariant:** `generateFacade(fixture.implPath)` contains the public unit signature/name and does **not** contain a sentinel string placed inside the implementation body.
2. **Pass and fail execution:** `runUnitTest` returns `ran: true` with passing cases for a valid test and failing cases (with assertion text, never implementation source) for a failing test.
3. **Barrier bypass detection:** `lintBarrier` returns zero violations for a clean test using `adapter.subjectSpecifier`, and flags an absolute-path import or direct file read of `fixture.implPath`.
4. **Block extraction:** `extractTestBlocks` extracts at least one named test block from a multi-test file (or documents file-level fallback).

Wire `test/language-adapter-typescript.test.ts` to run this suite against `typescriptAdapter` so the contract suite itself is verified in CI.

### 6. Contributor Guide (`CONTRIBUTING.md`)

Create a root `CONTRIBUTING.md` covering:
1. Local setup and verification commands (`pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`, `pnpm site:agents:check`).
2. Core project invariants (keyless by default, black-box oracle never reads implementation bodies, Apache-2.0 license and no copyleft dependencies).
3. Step-by-step guide to **Adding a New Language**:
   - Implementing `LanguageAdapter` under `src/languages/<lang>.ts`
   - Adding prompts under `prompts/` (or language-scoped prompt templates)
   - Registering in `src/languages/registry.ts`
   - Running `runLanguageAdapterContractTests` with a minimal fixture
   - Optional follow-ups: spec scaffolding (`src/spec/scaffold.ts`) and mutation engine (`src/mutation/`)
   - Updating compatibility tables in `README.md`, `site/`, and `SKILL.md`
4. Link `CONTRIBUTING.md` from `README.md`.

## Verification

- `pnpm lint`
- `pnpm typecheck`
- `pnpm test:unit` (including `test/language-adapter-typescript.test.ts` and registry/dispatch tests)
- Verify zero regression on all existing unit, property, triage, and E2E tests.

## Left to the Builder

- Exact decomposition of `seedLint` (moving or re-exporting from `src/languages/typescript.ts` vs. keeping a re-export in `src/pipeline/judge.ts`).
- Exact wording and examples in `CONTRIBUTING.md` (following `AGENTS.md` writing style: plain, direct English, no em dashes).
