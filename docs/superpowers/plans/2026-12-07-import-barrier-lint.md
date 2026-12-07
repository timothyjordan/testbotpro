# Import Barrier Lint Implementation Plan (TJ-1601)

Spec: [2026-12-07-import-barrier-lint-design.md](../specs/2026-12-07-import-barrier-lint-design.md)

## Tasks

### Task 1: Implement `src/triage/importLint.ts` and unit tests
- Create `src/triage/importLint.ts` exporting `importBarrierLint`, `BARRIER_BYPASS_CONFIDENCE_CAP` (`0.5`), and types (`ImportViolation`, `ImportViolationKind`, `ImportLintInput`).
- Parse `testCode` with TypeScript AST (`ts.createSourceFile`).
- Check static `import`, `export ... from`, `import x = require(...)`, dynamic `import(...)`, and `require(...)` specifiers against the allowlist (`allowedSpecifier`, bare package names, in-dir relative `./` paths).
- Check `readFileSync` / `readFile` / `createReadStream` / `open` calls whose literal path or `file://` URL matches `subjectPath`.
- Create `test/import-lint.test.ts` covering:
  - Clean test importing `@subject`, `@target`, `@cli`, bare packages (`vitest`, `fast-check`, `@playwright/test`, `node:assert`), and `./local-helper`.
  - Static absolute POSIX path import, Windows drive path import, `file://` URL import, and `../` parent-traversal import.
  - Static `export ... from '/abs/path'`.
  - Dynamic `import('/abs/path')` and `require('/abs/path')`.
  - `node:fs` `readFileSync(subjectPath)` and `fs.promises.readFile(subjectPath)` detection (and non-matching paths not falsely flagged).

### Task 2: Wire `importBarrierLint` into `src/pipeline/judge.ts` and add pipeline tests
- Move `GenerationRequestFile` read above the triage/cap block in `runJudge` so `request.importSpecifier` is available.
- Run `importBarrierLint` per unit with `allowedSpecifier: request.importSpecifier || manifest.importSpecifier` and `subjectPath: u.impl ?? u.app?.appDir ?? u.cli?.appDir`.
- When violations exist:
  - Merge violation messages into `notes`.
  - Cap finding confidence at `Math.min(opts.confidenceCap ?? 1, BARRIER_BYPASS_CONFIDENCE_CAP)`.
  - Skip writing stage-2 `classify/requests` files for that unit.
- Add integration test in `test/pipeline.test.ts` (or `test/import-lint.test.ts`) verifying that a generated test importing the subject by absolute path:
  - Is detected at judge time.
  - Reports the offending specifier in `finding.notes` and `findings.md`.
  - Has confidence below `DEFAULT_GATE_CONFIDENCE` (`shouldFail` returns `false`).
  - Produces no stage-2 classify request.
  - Leaves clean `@subject` tests unaffected.

### Task 3: Verify
- Run `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`.
- Confirm all checks pass, commit atomically per task, push branch, and open PR referencing `TJ-1601`.
