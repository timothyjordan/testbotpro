# Language Adapter Architecture and Contributor Guide Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extract a clean `LanguageAdapter` boundary for unit/property testing with TypeScript/JavaScript as the reference adapter, add a reusable adapter conformance test suite, and write `CONTRIBUTING.md` so open-source contributors can add new languages easily.

**Architecture:** Introduce `src/languages/` containing the `LanguageAdapter` interface (`types.ts`), an extension/ID registry (`registry.ts`), and the reference TS/JS adapter (`typescript.ts`) wrapping existing `facade.ts`, `execute.ts`, `importLint.ts`, `mechanical.ts`, and `prompts.ts`. Wire `plan`, `judge`, `prompts`, `extract`, and `triage` through the registry with `'typescript'` as the default for backwards compatibility, add a shared conformance test helper (`test/helpers/languageAdapterContract.ts`), and document the full contributor path in `CONTRIBUTING.md`.

**Tech Stack:** TypeScript, Node 22+, Vitest.

**Spec:** [docs/superpowers/specs/2026-12-08-language-adapter-and-contributing-design.md](../specs/2026-12-08-language-adapter-and-contributing-design.md)

## Global Constraints

- License is Apache-2.0; `CONTRIBUTING.md` must explicitly forbid copyleft-licensed tools or dependencies.
- Keep `src/sandbox/facade.ts` intact as the TypeScript structural barrier.
- Preserve backwards compatibility: `language?: string` defaults to `'typescript'` when omitted on `UnitTargetInput`, `UnitEntry`, `GenerationRequestFile`, and `GenerationRequest`.
- All existing public exports (`generateFacade`, `runGeneratedTest`, `importBarrierLint`, `triage`, etc.) must stay exported without breaking existing tests.
- Plain, direct English; never use em dashes or spaced hyphens as sentence punctuation.

## Review Focus

- Compound extensions (`.d.ts`, `.d.mts`, `.d.cts`) must match before single-dot extensions (`.ts`) in `resolveLanguageAdapter`; tested in Task 1.
- Unknown file extensions (e.g. `foo.py` before a Python adapter is registered) must throw an actionable error naming the extension, listing supported unit languages, and pointing out that E2E modes work with any language; tested in Task 1.
- `extractTestCode` currently hardcodes `ts|typescript|js|javascript` in its fenced code regex and would drop ` ```python ` or ` ```go ` blocks from future adapters; generalized and tested in Task 3.
- Old manifests written before `language` existed on `UnitEntry` / `GenerationRequestFile` must continue to work cleanly in `runJudge` by defaulting to `'typescript'`; tested in Task 3.
- E2E modes (`e2e-http`, `e2e-browser`, `e2e-cli`) must stay untouched and continue using the TypeScript E2E executors regardless of the target app's language; verified by existing E2E tests in Task 3.

---

### Task 1: `LanguageAdapter` Interface and Registry

**Files:**
- Create: `src/languages/types.ts`
- Create: `src/languages/registry.ts`
- Create: `src/languages/index.ts`
- Test: `test/language-registry.test.ts`

**Interfaces:**
- Consumes: `RunGeneratedTestOptions`, `TestRunResult` (`src/sandbox/execute.ts`), `ImportLintInput`, `ImportViolation` (`src/triage/importLint.ts`), `TestBlock` (`src/triage/mechanical.ts`).
- Produces: `LanguageAdapter` (`src/languages/types.ts`), `registerLanguageAdapter`, `getLanguageAdapter`, `resolveLanguageAdapter`, `listLanguageAdapters` (`src/languages/registry.ts`).

- [ ] **Step 1: Export `TestBlock` type from `src/triage/mechanical.ts`**

Change `interface TestBlock` to `export interface TestBlock` in `src/triage/mechanical.ts` so `src/languages/types.ts` can import it directly.

- [ ] **Step 2: Write failing tests in `test/language-registry.test.ts`**

Test:
- `resolveLanguageAdapter({ filePath: 'src/foo.ts' })` returns `'typescript'` adapter.
- `resolveLanguageAdapter({ filePath: 'dist/index.d.mts' })` and `.js` / `.mjs` / `.cjs` / `.tsx` all resolve to `'typescript'`.
- `resolveLanguageAdapter({ language: 'typescript' })` resolves explicitly regardless of extension.
- `resolveLanguageAdapter({ filePath: 'src/foo.py' })` throws an error mentioning `.py`, `typescript`, and E2E modes (`e2e-http` / `e2e-cli`).
- `getLanguageAdapter('unknown')` throws an error listing supported adapters.

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm exec vitest run test/language-registry.test.ts`
Expected: FAIL (cannot resolve `src/languages/registry.js`).

- [ ] **Step 4: Implement `src/languages/types.ts`, `src/languages/registry.ts`, `src/languages/index.ts`**

Define `LanguageAdapter` per the design spec and implement `getLanguageAdapter`, `resolveLanguageAdapter`, `registerLanguageAdapter`, and `listLanguageAdapters`. (Register `typescriptAdapter` in `registry.ts` once Task 2 creates it, or stub the minimal TS adapter in Task 2 and wire registry tests across Tasks 1-2.)

- [ ] **Step 5: Run test to verify it passes and commit**

Run: `pnpm exec vitest run test/language-registry.test.ts`
Expected: PASS.

```bash
git add src/languages/ src/triage/mechanical.ts test/language-registry.test.ts
git commit -m "feat(languages): define LanguageAdapter interface and registry"
```

---

### Task 2: TypeScript Reference Adapter and Conformance Test Suite

**Files:**
- Create: `src/languages/typescript.ts`
- Modify: `src/languages/registry.ts` (register `typescriptAdapter`)
- Create: `test/helpers/languageAdapterContract.ts`
- Test: `test/language-adapter-typescript.test.ts`

**Interfaces:**
- Consumes: `LanguageAdapter` (`src/languages/types.ts`), `generateFacade` (`src/sandbox/facade.ts`), `runGeneratedTest` (`src/sandbox/execute.ts`), `importBarrierLint` (`src/triage/importLint.ts`), `extractTestBlocks`, `classifyFailureMessage` (`src/triage/mechanical.ts`), `loadSystemPrompt` (`src/generate/prompts.ts`).
- Produces: `typescriptAdapter` (`src/languages/typescript.ts`), `runLanguageAdapterContractTests` (`test/helpers/languageAdapterContract.ts`).

- [ ] **Step 1: Export `classifyFailureMessage` from `src/triage/mechanical.ts`**

Extract the existing `isEnvironmentError` / `isSelfFailingAssertion` / `isMatcherCrash` check into an exported `classifyFailureMessage(failureMessage: string | undefined): 'environment' | 'test-wrong' | undefined` helper in `src/triage/mechanical.ts`.

- [ ] **Step 2: Write `test/helpers/languageAdapterContract.ts` and `test/language-adapter-typescript.test.ts`**

Implement `runLanguageAdapterContractTests(name, getAdapter, fixture)` verifying:
1. `generateFacade(fixture.implPath)` includes `fixture.unitName` and excludes `fixture.bodySentinel`.
2. `runUnitTest` reports `ran: true` with all passing cases for `fixture.passingTestCode` and at least one failing case (without `fixture.bodySentinel` in the failure message) for `fixture.failingTestCode`.
3. `lintBarrier` returns `[]` for `fixture.passingTestCode` and flags `fixture.barrierBypassTestCode`.
4. `extractTestBlocks` extracts expected test names from `fixture.passingTestCode`.

Wire `test/language-adapter-typescript.test.ts` to run `runLanguageAdapterContractTests` against `typescriptAdapter` using a temporary TS fixture with a distinct body sentinel string.

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm exec vitest run test/language-adapter-typescript.test.ts`
Expected: FAIL (cannot resolve `src/languages/typescript.js`).

- [ ] **Step 4: Implement `src/languages/typescript.ts` and register it in `src/languages/registry.ts`**

Wrap the existing TS/JS implementations in `typescriptAdapter`:
- `id: 'typescript'`
- `extensions: ['.d.ts', '.d.mts', '.d.cts', '.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']`
- `testFileExtension: '.test.ts'`
- `codeFenceLang: 'ts'`
- `subjectSpecifier: '@subject'`
- `generateFacade`, `runUnitTest`, `lintBarrier`, `extractTestBlocks`, `classifyFailure`, `loadSystemPrompt`, `buildClosingInstruction`, `lintTestHygiene`.

- [ ] **Step 5: Run tests to verify they pass and commit**

Run: `pnpm exec vitest run test/language-adapter-typescript.test.ts test/language-registry.test.ts`
Expected: PASS.

```bash
git add src/languages/typescript.ts src/languages/registry.ts src/triage/mechanical.ts test/helpers/languageAdapterContract.ts test/language-adapter-typescript.test.ts
git commit -m "feat(languages): add TypeScript reference adapter and contract test suite"
```

---

### Task 3: Wire Pipeline (`plan`, `judge`, `prompts`, `extract`, `triage`) Through `LanguageAdapter`

**Files:**
- Modify: `src/pipeline/types.ts`
- Modify: `src/pipeline/plan.ts`
- Modify: `src/pipeline/judge.ts`
- Modify: `src/generate/types.ts`
- Modify: `src/generate/prompts.ts`
- Modify: `src/generate/extract.ts`
- Modify: `src/triage/mechanical.ts`
- Test: `test/language-dispatch.test.ts`

**Interfaces:**
- Consumes: `resolveLanguageAdapter`, `getLanguageAdapter`, `registerLanguageAdapter` (`src/languages/registry.ts`).
- Produces: Adapter-driven unit/property execution across `plan`, `judge`, `prompts`, `extract`, and `triage`, with backwards-compatible `'typescript'` defaults.

- [ ] **Step 1: Write failing tests in `test/language-dispatch.test.ts`**

Test:
1. Registering a mock in-memory `LanguageAdapter` (e.g. `id: 'mocklang'`, `extensions: ['.mock']`, `testFileExtension: '_test.mock'`, `codeFenceLang: 'mock'`, `subjectSpecifier: 'subject'`) and running `runPlan` -> writing test -> `runJudge` dispatches `generateFacade`, `runUnitTest`, `lintBarrier`, `extractTestBlocks`, and `classifyFailure` to that mock adapter (and records `language: 'mocklang'` in `manifest.json` and request JSON).
2. `buildUserContent` uses the adapter's `codeFenceLang`, `subjectSpecifier`, and `buildClosingInstruction` when `language` is provided.
3. `extractTestCode` extracts fenced code blocks for arbitrary language tags (` ```python `, ` ```go `, ` ```rust `) in addition to ` ```ts `.
4. Legacy manifests without `language` on `UnitEntry` still run cleanly through `runJudge` using `'typescript'`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/language-dispatch.test.ts`
Expected: FAIL.

- [ ] **Step 3: Wire the pipeline modules**

- `src/pipeline/types.ts`: add optional `language?: string` to `UnitTargetInput`, `UnitEntry`, and `GenerationRequestFile`.
- `src/pipeline/plan.ts`: resolve adapter via `resolveLanguageAdapter({ language: t.language, filePath: t.types ?? t.impl })`, use `adapter.generateFacade`, `adapter.subjectSpecifier`, `adapter.testFileExtension`, and store `language: adapter.id`.
- `src/pipeline/judge.ts`: for unit targets, resolve `getLanguageAdapter(u.language ?? 'typescript')` and delegate `runUnitTest`, `lintBarrier`, `lintTestHygiene`, `extractTestBlocks`, and `classifyFailure`.
- `src/generate/types.ts` and `src/generate/prompts.ts`: add optional `language?: string` to `GenerationRequest` and delegate unit/property prompt assembly to the resolved adapter.
- `src/generate/extract.ts`: change fenced regex from `/```(?:ts|typescript|js|javascript)?\s*\n([\s\S]*?)```/i` to `/```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)```/`.
- `src/triage/mechanical.ts`: add optional `extractBlocks` and `classifyFailure` callbacks to `TriageInput` (defaulting to `extractTestBlocks` and `classifyFailureMessage`).

- [ ] **Step 4: Run full test suite, lint, and typecheck**

Run:
```bash
pnpm lint
pnpm typecheck
pnpm test:unit
```
Expected: All pass with zero regressions.

- [ ] **Step 5: Commit**

```bash
git add src/pipeline/ src/generate/ src/triage/mechanical.ts test/language-dispatch.test.ts
git commit -m "refactor(pipeline): dispatch unit and property stages through LanguageAdapter"
```

---

### Task 4: Write `CONTRIBUTING.md` and Link From `README.md`

**Files:**
- Create: `CONTRIBUTING.md`
- Modify: `README.md`

**Interfaces:**
- Consumes: `src/languages/types.ts`, `src/languages/registry.ts`, `src/languages/typescript.ts`, `test/helpers/languageAdapterContract.ts`.
- Produces: Complete open-source contributor guide for adding a new language adapter.

- [ ] **Step 1: Write `CONTRIBUTING.md`**

Include:
1. Local setup and verification commands (`pnpm install`, `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`, `pnpm site:agents:check`).
2. Core architectural invariants (keyless by default, black-box oracle never reads implementation bodies, Apache-2.0 license with no copyleft tools or dependencies).
3. Step-by-step **Adding a New Language** guide:
   - Implement `LanguageAdapter` in `src/languages/<lang>.ts` (explaining each method and its black-box invariant).
   - Add language prompts in `prompts/`.
   - Register in `src/languages/registry.ts`.
   - Add a conformance test using `runLanguageAdapterContractTests` from `test/helpers/languageAdapterContract.ts`.
   - Optional follow-ups: `scaffold` (`src/spec/scaffold.ts`) and mutation engines (`src/mutation/`).
   - Update compatibility tables in `README.md`, `site/`, and `SKILL.md` (and run `pnpm site:agents`).
4. PR checklist (branch from `main`, passing lint/typecheck/unit/site checks).

- [ ] **Step 2: Link `CONTRIBUTING.md` from `README.md`**

Add a short "Contributing / Adding a language" section or link near the bottom of `README.md` pointing directly to `CONTRIBUTING.md`.

- [ ] **Step 3: Verify checks pass and commit**

Run:
```bash
pnpm lint
pnpm typecheck
pnpm test:unit
```
Expected: All pass.

```bash
git add CONTRIBUTING.md README.md
git commit -m "docs: add CONTRIBUTING.md with guide for adding new language adapters"
```
