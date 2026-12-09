# Compatibility Clarity and Non-TS E2E Onboarding Design

## Intent and Why

`testbotpro` is meant to be broadly useful, not only to TypeScript/JavaScript teams. Today, unit and property testing require TypeScript or JavaScript, while end-to-end testing (`e2e-http`, `e2e-browser`, `e2e-cli`) is already language-agnostic because it drives any running HTTP server or executable binary as a black box.

That split is documented on [`site/getting-started.html`](../../../site/getting-started.html) and in [`README.md`](../../../README.md), but three gaps make non-TS adoption harder than it should be:

1. The homepage ([`site/index.html`](../../../site/index.html)) never states language compatibility, so visitors cannot tell up front what `testbotpro` supports.
2. [`SKILL.md`](../../../SKILL.md) (and its copy at `.agents/skills/testbotpro/SKILL.md`) says "in a JS/TS project" in its trigger description, which actively discourages agents from using `testbotpro` for E2E testing on Python, Go, Rust, or Ruby repos.
3. There is no copy-pasteable non-TS E2E onboarding path or automated CI test proving that `e2e-http` and `e2e-cli` actually work end-to-end against a non-JS/TS subject.

## Goals, Non-Goals, and Anti-Goals

**Goals:**
- State the compatibility split clearly on the homepage (`site/index.html`) and keep it consistent across `site/getting-started.html`, `site/how-it-works.html`, `README.md`, and `SKILL.md`.
- Provide two clear onboarding paths in `site/getting-started.html` and `README.md`: one for TS/JS projects (unit, property, and E2E) and one for non-TS projects (language-agnostic E2E via `targets.json`), backed by copy-pasteable example files in `examples/`.
- Mechanically verify the language-agnostic E2E claim in `pnpm test:unit` using a real non-JS/TS fixture (a tiny Python stdlib HTTP server and CLI script) run through `plan` and `judge`.
- Regenerate and validate site agent-readable artifacts (`pnpm site:agents`, `pnpm site:agents:check`, `pnpm check:agent-readability`).

**Non-Goals:**
- Adding new CLI flags for single-target E2E runs (`--cli-bin`, `--app-start`, etc.). `targets.json` remains the single contract format for E2E targets.
- Adding unit or property testing for non-JS/TS languages (that is Track 2 + Track 3).
- Redesigning the visual layout or branding of `site/`.

**Anti-Goals:**
- Claiming language support anywhere on the site or docs that is not backed by an automated test.
- Breaking existing TS/JS `plan`, `judge`, or `SKILL.md` frontmatter contracts.

## Constraints

- License is Apache-2.0; do not introduce copyleft tools or dependencies.
- Non-TS E2E tests in CI must not require installing external Python packages or third-party runtimes beyond standard `python3` (already present on Ubuntu CI runners and local dev machines). If `python3` is unavailable in an environment, skip gracefully rather than manufacturing a false failure, while verifying in CI that `python3` runs.
- Keep `SKILL.md` and `.agents/skills/testbotpro/SKILL.md` identical.
- Any edits to `site/*.html` must be followed by `pnpm site:agents` so `site/*.md` and `site/llms.txt` stay in sync and `pnpm site:agents:check` passes.

## Approaches Considered

- **Approach 1A (Chosen): Surface compatibility everywhere + copy-pasteable E2E examples + non-TS CI verification.**
  Keep `targets.json` as the single E2E contract format, add copy-pasteable examples in `examples/`, clarify compatibility on `site/index.html`, `site/getting-started.html`, `README.md`, and `SKILL.md`, and add a real Python stdlib E2E integration test in `test/`.
  *Why:* Zero CLI surface churn, directly fixes every discovery and onboarding gap, and proves the claim mechanically in CI.
- **Approach 1B (Rejected): Everything in 1A plus new single-target E2E CLI flags.**
  *Why:* `e2e-http` still requires routes, auth, and seeded users in JSON, so extra CLI flags would duplicate the contract format and widen the public CLI surface for marginal benefit.

## Concrete Design

### 1. Site and Documentation Compatibility Clarity

- **[`site/index.html`](../../../site/index.html):**
  - In the `#modes` section (right under the modes terminal or in the section subtitle), add a concise, scannable compatibility line stating: **Unit and property modes (`adversarial`, `property`) target TypeScript and JavaScript. End-to-end modes (`e2e-http`, `e2e-browser`, `e2e-cli`) work with any language.** Link directly to `/getting-started#works-on`.
- **[`site/getting-started.html`](../../../site/getting-started.html):**
  - In `#works-on` (and/or a dedicated "Two starting paths" subsection right below the compatibility table), provide two concise, copy-pasteable paths:
    1. **TypeScript / JavaScript project:** `testbotpro plan --unit ... --impl ... --spec ... --modes adversarial,property` (plus optional E2E).
    2. **Any other language (Python, Go, Rust, Ruby, etc.) for E2E:** copy an `e2e-http` or `e2e-cli` `targets.json` (showing a concrete Python/binary `start` or `bin` command), run `testbotpro plan --targets targets.json --modes e2e-http` (or `e2e-cli` / `e2e-browser`), generate tests, and run `testbotpro judge`.
  - Explicitly note that Node 22+ is only needed to run the `testbotpro` CLI and generated test runner, not to write the app under test.
- **[`README.md`](../../../README.md):**
  - Under the compatibility section, link to the new `examples/` E2E target templates so readers have an immediate copy-paste starting point for non-TS apps and CLIs.
- **[`SKILL.md`](../../../SKILL.md) and `.agents/skills/testbotpro/SKILL.md`:**
  - Update the `description` in YAML frontmatter so it states unit and property tests for JS/TS projects and language-agnostic E2E tests (`e2e-http`, `e2e-browser`, `e2e-cli`) for apps and CLIs in any language.
  - Ensure `Step 0: pick targets` clearly covers non-TS E2E targets (`targets.json` with `kind: "e2e-http"` or `kind: "e2e-cli"`).
- **Site agent-readable artifacts:**
  - Run `pnpm site:agents` to regenerate `site/index.md`, `site/getting-started.md`, `site/how-it-works.md`, `site/llms.txt`, and `site/sitemap.md`, then verify with `pnpm site:agents:check` and `pnpm check:agent-readability`.

### 2. Copy-Pasteable E2E Examples (`examples/`)

Add two minimal, self-contained example target files alongside `examples/targets.example.json`:
- `examples/targets.e2e-http.example.json`: shows a `kind: "e2e-http"` target starting a non-TS server (e.g., `["python3", "server.py"]`), with `healthPath`, `resetPath`, `users`, and `contract`.
- `examples/targets.e2e-cli.example.json`: shows a `kind: "e2e-cli"` target invoking a non-TS CLI binary (e.g., `["python3", "cli.py"]`), with `contract.summary` and `contract.usage`.

### 3. Non-TS E2E Verification Test (`test/`)

Add a real integration test `test/e2e-non-ts.test.ts` backed by minimal zero-dependency Python stdlib fixtures under `test/fixtures/python-e2e/`:
- `test/fixtures/python-e2e/server.py`: a small `http.server` app that binds to port `0`, prints `TESTBOTPRO_PORT=<port>` (flushed), serves `/health` (`200`), `/reset` (`POST`), `/login` (sets a session cookie), and `/notes/:id` (with a deliberate authorization bug or toggleable behavior, plus a clean variant).
- `test/fixtures/python-e2e/cli.py`: a small Python CLI script that accepts flags/subcommands, prints output, and exits with documented codes (including a deliberate spec mismatch on one edge case).
- `test/fixtures/python-e2e/http-spec.md` and `cli-spec.md`: normalized specs for both fixtures.
- `test/e2e-non-ts.test.ts`:
  - Runs `runPlan` -> writes a spec-derived test file -> runs `runJudge` against `server.py` (`e2e-http`) and `cli.py` (`e2e-cli`).
  - Verifies that `judge` boots/invokes the Python subject, reproduces the failure across runs, produces a `candidate-bug` finding with full confidence, and passes clean cases with zero false findings.

## Verification

- `pnpm lint`
- `pnpm typecheck`
- `pnpm test:unit` (including `test/e2e-non-ts.test.ts`)
- `pnpm site:agents:check`
- `pnpm check:agent-readability`

## Left to the Builder

- Exact copy polish on `site/index.html` and `site/getting-started.html` matching existing CSS classes and tone (`site/BRAND.md`).
- Exact route/flag details in the `test/fixtures/python-e2e/` fixtures, provided they stay zero-dependency Python 3 stdlib and exercise both pass and reproduced-fail paths through `runPlan` + `runJudge`.
