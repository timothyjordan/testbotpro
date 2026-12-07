# Import Barrier Lint Design (TJ-1601)

## Problem

The spec-only barrier currently relies on what the test writer is given (a request file containing only `specText`, `facade`, `mode`, and `importSpecifier`). Nothing inspects the generated test file to verify that it reached the subject exclusively through the sandbox alias (`@subject`, `@target`, or `@cli`).

Relative imports outside the temp directory fail naturally because `runGeneratedTest` runs Vitest with `root` set to a fresh temp directory. Absolute paths (`import { clamp } from '/abs/path/src/clamp.ts'`), `file://` URLs, dynamic `import('/abs/path/...')`, and `node:fs` reads of the subject path all resolve and execute cleanly, producing findings at full confidence that can block CI (`DEFAULT_GATE_CONFIDENCE = 0.8`).

## Design

### 1. New module: `src/triage/importLint.ts`

Export a pure, deterministic AST-based linter using the TypeScript compiler API (matching `extractTestBlocks` in `src/triage/mechanical.ts`):

```ts
export type ImportViolationKind =
  | 'absolute-import'
  | 'file-url-import'
  | 'parent-escape-import'
  | 'dynamic-import'
  | 'fs-subject-read';

export interface ImportViolation {
  kind: ImportViolationKind;
  specifier: string;
  message: string;
}

export interface ImportLintInput {
  testCode: string;
  allowedSpecifier: string; // '@subject' | '@target' | '@cli'
  subjectPath?: string;
}

export function importBarrierLint(input: ImportLintInput): ImportViolation[];
```

#### Detection rules

Parse `testCode` with `ts.createSourceFile('generated.test.ts', testCode, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS)` and walk the AST:

1. **Static module specifiers:**
   - `import ... from '<spec>'` (`ts.ImportDeclaration`)
   - `export ... from '<spec>'` (`ts.ExportDeclaration` with `moduleSpecifier`)
   - `import x = require('<spec>')` (`ts.ExternalModuleReference`)
2. **Dynamic module specifiers:**
   - `import('<spec>')` (`ts.CallExpression` whose `expression.kind === ts.SyntaxKind.ImportKeyword` and first argument is a string literal or no-substitution template literal)
   - `require('<spec>')` (`ts.CallExpression` whose `expression` is identifier `require` and first argument is a string literal or no-substitution template literal)
3. **Specifier classification:**
   - **Allowed:**
     - Exact match with `input.allowedSpecifier` (`@subject`, `@target`, `@cli`).
     - Bare package specifiers (such as `vitest`, `fast-check`, `@playwright/test`, `node:assert`, `@scope/pkg/subpath`): does not start with `/`, `\`, `.`, `~`, `file:`, or a Windows drive prefix (`^[A-Za-z]:[\\/]`).
     - Relative paths that stay inside the temp work directory (for example `./helper.js`), checked by resolving against a virtual root `/work` and confirming the normalized path remains under `/work/`.
   - **Flagged:**
     - `file://` URLs (`kind: 'file-url-import'`, or `'dynamic-import'` for dynamic `import()`/`require()`).
     - Absolute POSIX paths (`/foo/...`), Windows drive paths (`C:\...`, `C:/...`), UNC paths (`\\host\...`), or `~/` home paths (`kind: 'absolute-import'`, or `'dynamic-import'` for dynamic `import()`/`require()`).
     - Relative paths that traverse above the temp work directory (`../...`, `kind: 'parent-escape-import'`, or `'dynamic-import'`).
4. **Filesystem reads of the subject (`node:fs` / `fs`):**
   - When `input.subjectPath` is provided, normalize it (resolving POSIX/Windows separators).
   - Inspect calls to `readFileSync`, `readFile`, `createReadStream`, or `open` (either direct identifier calls or property access calls such as `fs.readFileSync(...)` / `fsPromises.readFile(...)`).
   - If the first argument is a string literal or no-substitution template literal (or `fileURLToPath('file://...')`) that resolves to `input.subjectPath` (exact match after normalization, or `file://` URL decoding to `input.subjectPath`), emit `{ kind: 'fs-subject-read', specifier, message }`.

Violations are deduplicated by `(kind, specifier)`.

### 2. Wiring in `src/pipeline/judge.ts`

In `runJudge`, read the unit's `GenerationRequestFile` before finalizing findings (it is already read right after findings are built) to obtain `request.importSpecifier` (falling back to `manifest.importSpecifier`).

Run:
```ts
const barrierViolations = importBarrierLint({
  testCode,
  allowedSpecifier: request.importSpecifier || manifest.importSpecifier,
  subjectPath: u.impl ?? u.app?.appDir ?? u.cli?.appDir,
});
```

When `barrierViolations.length > 0`:
1. Append each violation's `message` (naming the offending specifier) to the finding's `notes` array alongside any `seedLint` notes.
2. Cap the unit's finding confidence at `BARRIER_BYPASS_CONFIDENCE_CAP = 0.5` (strictly below `DEFAULT_GATE_CONFIDENCE = 0.8`, so `shouldFail()` never blocks a build). Apply `Math.min(opts.confidenceCap ?? 1, BARRIER_BYPASS_CONFIDENCE_CAP)` via `capFindingsConfidence`.
3. Skip emitting stage-2 `classify/requests/*.json` for that unit so the bypassed finding cannot be promoted to `spec-violation` or waste classifier budget.

When `barrierViolations.length === 0`, behavior, findings, and confidences are completely unchanged.

### 3. Reporting

Existing renderers already surface `notes` and confidence:
- `src/report/markdown.ts` prints each entry in `f.notes` as `- ⚠️ <note>`, so the offending specifier is surfaced directly in `findings.md` and stdout.
- `src/report/sarif.ts` sets `level: f.confidence >= 0.8 ? 'error' : 'warning'`, so bypassed findings appear as warnings rather than errors.

## Non-goals

- Runtime verification of `fileDeny: true` in `harness/common/capabilities.json` (tracked separately).
- Blocking dynamically computed path strings (for example `import(a + b)`), since static AST analysis cannot resolve arbitrary runtime expressions without false positives.
- Modifying `src/sandbox/facade.ts`.
