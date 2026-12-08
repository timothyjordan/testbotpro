# Compatibility Clarity and Non-TS E2E Onboarding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clearly state TypeScript/JavaScript unit compatibility and language-agnostic E2E support across the site, README, and skill, provide copy-pasteable non-TS E2E examples, and verify non-TS `e2e-http` and `e2e-cli` execution in CI.

**Architecture:** Keep `targets.json` as the single E2E contract format. Prove the language-agnostic E2E claim first with zero-dependency Python 3 stdlib fixtures (`http.server` and CLI script) exercised through `runPlan` and `runJudge`, then add copy-pasteable templates in `examples/`, and update `site/index.html`, `site/getting-started.html`, `README.md`, and `SKILL.md` (plus `.agents/skills/testbotpro/SKILL.md`), regenerating site agent-readable artifacts via `pnpm site:agents`.

**Tech Stack:** TypeScript, Node 22+, Vitest, Python 3 stdlib (test fixtures only), static HTML/Markdown site tooling (`pnpm site:agents`).

**Spec:** [docs/superpowers/specs/2026-12-08-compatibility-and-e2e-onboarding-design.md](../specs/2026-12-08-compatibility-and-e2e-onboarding-design.md)

## Global Constraints

- License is Apache-2.0; do not name, import, or suggest copyleft-licensed tools.
- Non-TS E2E tests must use zero external Python dependencies (Python 3 stdlib only) and skip gracefully only if `python3` is absent from `PATH`.
- `SKILL.md` and `.agents/skills/testbotpro/SKILL.md` must stay byte-for-byte identical.
- Any edit to `site/*.html` must be followed by `pnpm site:agents` and pass `pnpm site:agents:check` and `pnpm check:agent-readability`.
- Plain, direct English; never use em dashes or spaced hyphens as sentence punctuation.

## Review Focus

- `python3` stdout buffering can hide `TESTBOTPRO_PORT=<n>` until process exit if stdout is not flushed; `server.py` must flush stdout immediately on listen (tested by `e2e-http` boot in Task 1).
- `SKILL.md` frontmatter parser (`parseSkillFrontmatter` in `src/skill/frontmatter.ts`) expects single-line `description:` without breaking YAML structure; Task 3 verifies `test/skill.frontmatter.test.ts` and `test/skill.shim.test.ts` stay green.
- `examples/*.json` files must parse cleanly as valid `TargetInput[]` arrays (validated by a test in Task 2).
- `site/index.md` and `site/getting-started.md` drift if `pnpm site:agents` is forgotten; Task 3 verifies `pnpm site:agents:check` and `pnpm check:agent-readability`.
- Non-TS E2E test must verify both a clean passing case (zero findings) and a real spec violation (reproduced `candidate-bug` at confidence `1.0`) so it cannot pass trivially on a broken runner (covered in Task 1).

---

### Task 1: Non-TS E2E Fixtures and CI Verification Test

**Files:**
- Create: `test/fixtures/python-e2e/server.py`
- Create: `test/fixtures/python-e2e/http-spec.md`
- Create: `test/fixtures/python-e2e/cli.py`
- Create: `test/fixtures/python-e2e/cli-spec.md`
- Test: `test/e2e-non-ts.test.ts`

**Interfaces:**
- Consumes: `runPlan` (`src/pipeline/plan.ts`), `runJudge` (`src/pipeline/judge.ts`), `E2ETargetInput` and `CLITargetInput` (`src/pipeline/types.ts`).
- Produces: Automated verification that `e2e-http` and `e2e-cli` work end-to-end against non-JS/TS subjects (`python3`).

- [ ] **Step 1: Create Python stdlib HTTP fixture and spec**

Create `test/fixtures/python-e2e/server.py` using Python 3 stdlib (`http.server`, `json`, `sys`):
- Bind to `("127.0.0.1", 0)`, print `TESTBOTPRO_PORT=<port>` with `flush=True`.
- Serve `GET /health` -> `200 {"ok": true}`.
- Serve `POST /reset` -> resets in-memory notes map (`note-alice` owned by `alice`, `note-bob` owned by `bob`) and returns `200 {"reset": true}`.
- Serve `POST /login` with JSON `{ "handle": "alice" | "bob" }` -> sets `Set-Cookie: sid=<handle>; Path=/` and returns `200 {"handle": "<handle>"}`.
- Serve `GET /notes/<id>`: requires valid `sid` cookie (401 otherwise), returns `200` with the note **without** checking ownership (deliberate IDOR bug for the adversarial test to catch), and `GET /me` returns `200 {"handle": "<sid>"}` (clean passing case).

Create `test/fixtures/python-e2e/http-spec.md` with normalized spec claims:
- `GET /me` returns the authenticated user's handle.
- A logged-in user must not be able to read another user's note via `GET /notes/:id` (must return 403 or 404).

- [ ] **Step 2: Create Python stdlib CLI fixture and spec**

Create `test/fixtures/python-e2e/cli.py` using Python 3 stdlib (`sys`):
- `greet <name>` prints `Hello, <name>!` and exits `0`.
- `--version` prints `py-demo 1.0.0` and exits `0`.
- Unknown flag `--bogus` prints an error to stderr but exits `0` instead of non-zero (deliberate exit-code bug for the adversarial test to catch).

Create `test/fixtures/python-e2e/cli-spec.md` with normalized spec claims:
- `greet <name>` prints `Hello, <name>!` and exits 0.
- Unknown flags must exit with a non-zero exit code.

- [ ] **Step 3: Write `test/e2e-non-ts.test.ts`**

Write tests (checking `python3 --version` availability first and skipping cleanly only if absent):
1. `e2e-http against a Python stdlib server`: runs `runPlan` with `kind: 'e2e-http'` and `start: ['python3', 'server.py']`, writes a Vitest test importing `@target` with one passing test (`GET /me`) and one failing test (`alice` reading `note-bob` expects 403/404), runs `runJudge` with `reproduce: 2`, and asserts:
   - `result.units[0].testsPresent === true`
   - exactly 1 finding with `classification === 'candidate-bug'`, `failedRuns === 2`, `totalRuns === 2`, `confidence === 1`.
2. `e2e-cli against a Python stdlib CLI`: runs `runPlan` with `kind: 'e2e-cli'` and `bin: ['python3', 'cli.py']`, writes a Vitest test importing `@cli` with one passing test (`greet world`) and one failing test (`--bogus` expects non-zero exit code), runs `runJudge` with `reproduce: 2`, and asserts:
   - `result.units[0].testsPresent === true`
   - exactly 1 finding with `classification === 'candidate-bug'`, `failedRuns === 2`, `totalRuns === 2`, `confidence === 1`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/e2e-non-ts.test.ts`
Expected: PASS (2 tests passing).

- [ ] **Step 5: Commit**

```bash
git add test/fixtures/python-e2e/ test/e2e-non-ts.test.ts
git commit -m "test(e2e): verify language-agnostic e2e-http and e2e-cli against Python fixtures"
```

---

### Task 2: Copy-Pasteable Non-TS E2E Example Target Files

**Files:**
- Create: `examples/targets.e2e-http.example.json`
- Create: `examples/targets.e2e-cli.example.json`
- Test: `test/examples-targets.test.ts`

**Interfaces:**
- Consumes: `E2ETargetInput`, `CLITargetInput`, `isE2ETarget`, `isCliTarget` (`src/pipeline/types.ts`).
- Produces: Copy-pasteable `targets.json` templates referenced from docs and site.

- [ ] **Step 1: Write `test/examples-targets.test.ts`**

Validate that `examples/targets.example.json`, `examples/targets.e2e-http.example.json`, and `examples/targets.e2e-cli.example.json` all parse as non-empty JSON arrays matching `TargetInput[]` (checking `isE2ETarget` for the HTTP example and `isCliTarget` for the CLI example, and verifying required fields `start`, `appDir`, `healthPath`, `resetPath`, `users`, `contract` / `bin`, `appDir`, `contract.summary`).

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm exec vitest run test/examples-targets.test.ts`
Expected: FAIL (ENOENT on the two new example files).

- [ ] **Step 3: Create `examples/targets.e2e-http.example.json` and `examples/targets.e2e-cli.example.json`**

Create minimal, realistic, copy-pasteable JSON templates showing `["python3", "server.py"]` for `e2e-http` and `["python3", "cli.py"]` for `e2e-cli`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm exec vitest run test/examples-targets.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add examples/targets.e2e-http.example.json examples/targets.e2e-cli.example.json test/examples-targets.test.ts
git commit -m "docs(examples): add e2e-http and e2e-cli target templates for non-TS projects"
```

---

### Task 3: Surface Compatibility and Onboarding Paths on Site, README, and SKILL.md

**Files:**
- Modify: `site/index.html`
- Modify: `site/getting-started.html`
- Modify: `README.md`
- Modify: `SKILL.md`
- Modify: `.agents/skills/testbotpro/SKILL.md`
- Regenerate: `site/index.md`, `site/getting-started.md`, `site/how-it-works.md`, `site/llms.txt`, `site/sitemap.md` (via `pnpm site:agents`)

**Interfaces:**
- Consumes: `examples/targets.e2e-http.example.json`, `examples/targets.e2e-cli.example.json`.
- Produces: Consistent compatibility messaging and TS/JS vs. non-TS E2E onboarding paths across site, README, and skill.

- [ ] **Step 1: Update `site/index.html`**

In the `#modes` section, add a clear compatibility callout stating that unit and property modes (`adversarial`, `property`) support TypeScript and JavaScript, while end-to-end modes (`e2e-http`, `e2e-browser`, `e2e-cli`) work with any language, linking to `/getting-started#works-on`.

- [ ] **Step 2: Update `site/getting-started.html`**

In `#works-on`, add two concise, copy-pasteable starting paths directly below the compatibility table:
1. TypeScript / JavaScript projects (unit + property + optional E2E).
2. Non-TypeScript projects (Python, Go, Rust, Ruby, etc.) using `targets.json` with `e2e-http`, `e2e-cli`, or `e2e-browser`.

- [ ] **Step 3: Update `README.md`**

Under the compatibility section (around lines 46-55), link directly to `examples/targets.e2e-http.example.json` and `examples/targets.e2e-cli.example.json` with a short non-TS E2E quickstart snippet.

- [ ] **Step 4: Update `SKILL.md` and `.agents/skills/testbotpro/SKILL.md`**

Update frontmatter `description` (keeping it a valid single-line YAML value) so it triggers on unit/property tests in JS/TS projects **and** language-agnostic E2E tests (`e2e-http`, `e2e-browser`, `e2e-cli`) in any language. Ensure `Step 0` mentions non-TS E2E `targets.json` cleanly. Copy `SKILL.md` to `.agents/skills/testbotpro/SKILL.md` so both are identical.

- [ ] **Step 5: Regenerate site agent-readable artifacts and run full checks**

Run:
```bash
pnpm site:agents
pnpm site:agents:check
pnpm check:agent-readability
pnpm lint
pnpm typecheck
pnpm test:unit
```
Expected: All commands exit 0 with zero errors.

- [ ] **Step 6: Commit**

```bash
git add site/ README.md SKILL.md .agents/skills/testbotpro/SKILL.md
git commit -m "docs(site,skill): clarify TS/JS unit and language-agnostic E2E compatibility"
```
