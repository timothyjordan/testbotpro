# Post-Install Prompt and `/testbotpro init` Setup Flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Print a post-install next-step prompt pointing users to `/testbotpro init` after `npx testbotpro install` (and `testbotpro skill` / `skill add`) succeeds, add the progressive-disclosure `/testbotpro init` setup flow and bundled stop hook to `skills/testbotpro/`, and update the Quickstart docs.

**Architecture:** `src/skill/shim.ts` prints a concise next-step banner after successful `install` / `add` runs (suppressed on non-zero exit or `--json`). `skills/testbotpro/SKILL.md` stays lean with a short Setup trigger that loads `skills/testbotpro/references/init.md` only during initialization, and bundles `skills/testbotpro/scripts/stop-testbotpro.mjs` in byte-parity with `harness/claude/hooks/stop-testbotpro.mjs` so hook wiring works without `node_modules/testbotpro`. `test/version.test.ts` guards recursive parity across `skills/testbotpro/` and `.agents/skills/testbotpro/`.

**Tech Stack:** TypeScript, Node 22+, Vitest, Commander, Markdown/HTML static site scripts (`pnpm site:agents`).

**Spec:** `docs/superpowers/specs/2026-12-11-install-init-prompt-design.md` (Linear: TJ-2278)

## Global Constraints

- `skills/testbotpro/SKILL.md` frontmatter must stay strict-YAML valid (`description` <= 1024 chars, no unquoted `: ` or ` #`), with `metadata.version` equal to `package.json` `version`.
- `skills/testbotpro/` and `.agents/skills/testbotpro/` must stay byte-identical across all files (`SKILL.md`, `references/init.md`, `scripts/stop-testbotpro.mjs`).
- `skills/testbotpro/scripts/stop-testbotpro.mjs` must stay byte-identical to `harness/claude/hooks/stop-testbotpro.mjs`.
- `site/getting-started.html` and `site/getting-started.md` must stay in parity; regenerate artifacts with `pnpm site:agents` and verify with `pnpm site:agents:check` and `pnpm check:agent-readability`.
- Apache-2.0 license only; plain, direct English with no em dashes or spaced hyphens as sentence punctuation.
- `pnpm lint`, `pnpm typecheck`, and `pnpm test:unit` must pass before committing.

## Review Focus

- `--json` (including `--json=true`) forwarded to `testbotpro install` or `testbotpro skill add` must suppress the post-install prompt so stdout remains valid JSON.
- Failed installs (non-zero exit from `npm install -g` or `npx skills`) and non-install `testbotpro skill` actions (`remove`, `uninstall`, `check`, `update`, `list`) must never print the post-install prompt.
- A symlinked `CLAUDE.md` -> `AGENTS.md` or a `reporig`-managed fence (`<!-- reporig:start -->`) must be handled without breaking symlinks or editing inside managed blocks during `/testbotpro init`.
- Repos that ran `npx testbotpro install` without `testbotpro` in `node_modules` must still be able to wire the stop hook via the bundled `scripts/stop-testbotpro.mjs` (invoked with `node <path>`, never bare executable path) without clobbering existing JSON or Git hooks.
- Adding, editing, or forgetting to mirror any file under `skills/testbotpro/` (including nested `references/` and `scripts/`) must fail `test/version.test.ts`.

---

### Task 1: Post-install next-step prompt in `src/skill/shim.ts`

**Files:**
- Modify: `src/skill/shim.ts:193-224`
- Test: `test/skill.shim.test.ts`
- Test: `test/harness.e2e.test.ts:145-240`

**Interfaces:**
- Consumes: `SkillShimAction`, `SkillShimOptions`, `CommandRunner`, `spawnCommand` in `src/skill/shim.ts`
- Produces:
  - `export function shouldPrintPostInstallPrompt(action: SkillShimAction, opts: SkillShimOptions): boolean`
  - `export function formatPostInstallPrompt(): string`
  - `export async function runSkillShim(action: SkillShimAction, opts: SkillShimOptions, deps?: { run?: CommandRunner; log?: (msg: string) => void }): Promise<number>`
  - `export async function runInstallShim(opts: SkillShimOptions, deps?: { run?: CommandRunner; log?: (msg: string) => void }): Promise<number>`

- [ ] **Step 1: Write failing unit tests in `test/skill.shim.test.ts`**

Add tests covering:
- `shouldPrintPostInstallPrompt`: returns `true` for `'install'` and `'add'` without `--json`; returns `false` for `'remove'`, `'uninstall'`, `'check'`, `'update'`, `'list'`; returns `false` when `extraArgs` includes `'--json'` or `'--json=true'`.
- `formatPostInstallPrompt`: includes `/testbotpro init`, natural-language fallback (`run testbotpro init`), `AGENTS.md`, `CLAUDE.md`, and mentions the optional stop hook.
- `runInstallShim`:
  - logs the post-install prompt when `npx skills add` exits `0` (both local and `-g`),
  - does NOT log the prompt when `npx skills add` exits non-zero,
  - does NOT log the prompt when `npm install -g` exits non-zero,
  - does NOT log the prompt when `extraArgs` includes `--json`.
- `runSkillShim`:
  - logs the post-install prompt for `'install'` and `'add'` when exit code is `0` (unless `--json`),
  - does NOT log the prompt for `'remove'`, `'uninstall'`, `'check'`, `'update'`, `'list'`, or on non-zero exit.

```ts
describe('post-install prompt', () => {
  it('prints only for install/add actions and suppresses when --json is passed', () => {
    expect(shouldPrintPostInstallPrompt('install', {})).toBe(true);
    expect(shouldPrintPostInstallPrompt('add', {})).toBe(true);
    expect(shouldPrintPostInstallPrompt('install', { extraArgs: ['--json'] })).toBe(false);
    expect(shouldPrintPostInstallPrompt('add', { extraArgs: ['--json=true'] })).toBe(false);
    for (const action of ['remove', 'uninstall', 'check', 'update', 'list'] as const) {
      expect(shouldPrintPostInstallPrompt(action, {})).toBe(false);
    }
  });

  it('includes /testbotpro init, chat fallback, AGENTS.md/CLAUDE.md, and optional stop hook', () => {
    const text = formatPostInstallPrompt();
    expect(text).toContain('/testbotpro init');
    expect(text).toContain('run testbotpro init');
    expect(text).toContain('AGENTS.md');
    expect(text).toContain('CLAUDE.md');
    expect(text).toMatch(/stop hook/i);
  });
});
```

- [ ] **Step 2: Write failing CLI E2E assertions in `test/harness.e2e.test.ts`**

In the existing `CLI E2E: install and skill npx-skills shim (offline stubbed PATH)` suite:
- Assert `res.stdout` contains `/testbotpro init` on `testbotpro install`, `testbotpro -g install`, `testbotpro install -g`, and `testbotpro skill -a <harness> -y`.
- Assert `rem.stdout`, `chk.stdout`, and `legacyChk.stdout` do NOT contain `/testbotpro init`.
- Add a test case asserting `testbotpro install --json` exits `0` and `res.stdout` does NOT contain `/testbotpro init`.

- [ ] **Step 3: Run tests to verify they fail**

Run: `pnpm exec vitest run test/skill.shim.test.ts test/harness.e2e.test.ts`
Expected: FAIL (`shouldPrintPostInstallPrompt` / `formatPostInstallPrompt` not exported, E2E stdout missing `/testbotpro init`).

- [ ] **Step 4: Implement post-install prompt helpers and wiring in `src/skill/shim.ts`**

Implement:
- `shouldPrintPostInstallPrompt(action: SkillShimAction, opts: SkillShimOptions): boolean`: true iff `(action === 'install' || action === 'add')` and no token in `opts.extraArgs ?? []` equals `'--json'` or starts with `'--json='`.
- `formatPostInstallPrompt(): string`: returns the concise multi-line message:
  ```text

  Next step: wire testbotpro into your agent rules so it runs automatically.
  In your coding agent, run:

    /testbotpro init

  (Or ask: "run testbotpro init" in agents without slash commands.)
  This inspects your AGENTS.md / CLAUDE.md, recommends repo vs. global placement,
  and optionally sets up the post-change stop hook.
  ```
- In `runSkillShim`: accept `deps.log` (default `(m: string) => console.log(m)`), capture exit `code`, and if `code === 0 && shouldPrintPostInstallPrompt(action, opts)`, call `log(formatPostInstallPrompt())`.
- In `runInstallShim`: capture exit `code` from `run('npx', buildSkillsArgs('install', opts))`, and if `code === 0 && shouldPrintPostInstallPrompt('install', opts)`, call `log(formatPostInstallPrompt())`.

- [ ] **Step 5: Run tests, lint, and typecheck to verify Task 1 passes**

Run: `pnpm exec vitest run test/skill.shim.test.ts test/harness.e2e.test.ts && pnpm typecheck && pnpm lint`
Expected: PASS with 0 errors.

- [ ] **Step 6: Commit Task 1**

```bash
git add src/skill/shim.ts test/skill.shim.test.ts test/harness.e2e.test.ts
git commit -m "feat(install): prompt user to run /testbotpro init after skill install (TJ-2278)"
```

---

### Task 2: `/testbotpro init` skill flow, bundled stop hook, and packaging parity (TDD via `writing-skills`)

**Files:**
- Modify: `skills/testbotpro/SKILL.md`
- Create: `skills/testbotpro/references/init.md`
- Create: `skills/testbotpro/scripts/stop-testbotpro.mjs`
- Modify: `.agents/skills/testbotpro/SKILL.md`
- Create: `.agents/skills/testbotpro/references/init.md`
- Create: `.agents/skills/testbotpro/scripts/stop-testbotpro.mjs`
- Modify: `test/version.test.ts:62-75`

**Interfaces:**
- Consumes: `harness/claude/hooks/stop-testbotpro.mjs`, `parseSkillFrontmatter` / `frontmatterBlock` in `src/skill/frontmatter.ts`
- Produces:
  - `skills/testbotpro/SKILL.md` with updated `description` (<= 1024 chars, YAML-valid) and `## Setup (\`/testbotpro init\`)` trigger section routing to `references/init.md`
  - `skills/testbotpro/references/init.md` with the 4-step inspect -> recommend -> confirm/apply -> optional stop hook workflow
  - `skills/testbotpro/scripts/stop-testbotpro.mjs` byte-identical to `harness/claude/hooks/stop-testbotpro.mjs`
  - Mirrored copies under `.agents/skills/testbotpro/`
  - Recursive directory parity test and hook-script parity test in `test/version.test.ts`

- [ ] **Step 1: RED (Skill TDD baseline via `writing-skills`)**

Dispatch a fresh subagent WITHOUT the new `init` instructions (giving it only the current `skills/testbotpro/SKILL.md` and a realistic test fixture scenario: a git repo with an `AGENTS.md` containing a `<!-- reporig:start --> ... <!-- reporig:end -->` managed block and an existing `## Testing` section, a symlinked `CLAUDE.md -> AGENTS.md`, an existing `.claude/settings.json` with another hook, and no `node_modules/testbotpro`, where the user asks to run `/testbotpro init`). Record exact baseline failures (e.g., running testing Steps 0 to 5 instead of setup, editing without asking, missing repo-vs-global recommendation, editing inside managed fences, duplicating headings, skipping the optional stop hook, or wiring a broken `node_modules/testbotpro/...` path).

- [ ] **Step 2: Write failing packaging parity tests in `test/version.test.ts`**

Update `describe('skill packaging', ...)` in `test/version.test.ts` to:
1. Recursively collect all relative file paths under `skills/testbotpro/` and `.agents/skills/testbotpro/` and assert both file lists match (`['SKILL.md', 'references/init.md', 'scripts/stop-testbotpro.mjs']`) and every file's contents are byte-identical.
2. Assert `skills/testbotpro/scripts/stop-testbotpro.mjs` is byte-identical to `harness/claude/hooks/stop-testbotpro.mjs`.
3. Assert `skills/testbotpro/SKILL.md` references `references/init.md` and mentions `/testbotpro init`.

- [ ] **Step 3: Run `test/version.test.ts` to verify it fails**

Run: `pnpm exec vitest run test/version.test.ts`
Expected: FAIL (missing `references/init.md` and `scripts/stop-testbotpro.mjs`).

- [ ] **Step 4: Author `skills/testbotpro/SKILL.md`, `skills/testbotpro/references/init.md`, and bundle `scripts/stop-testbotpro.mjs`**

1. Copy `harness/claude/hooks/stop-testbotpro.mjs` verbatim to `skills/testbotpro/scripts/stop-testbotpro.mjs`.
2. Update `skills/testbotpro/SKILL.md`:
   - Add `/testbotpro init` / wiring testbotpro into `AGENTS.md` or `CLAUDE.md` to `description` (keep strictly <= 1024 chars and YAML-valid with no unquoted `: ` or ` #`).
   - Add a brief `## Setup (\`/testbotpro init\`)` section right before `## Step 0: pick targets` stating: when invoked as `/testbotpro init` (or asked to initialize or wire testbotpro into `AGENTS.md`, `CLAUDE.md`, or hooks), stop before Step 0, read `references/init.md` in this skill directory, and follow that setup workflow instead of running Steps 0 to 5.
3. Write `skills/testbotpro/references/init.md` addressing every baseline failure observed in Step 1:
   - **Step 1: Inspect existing files (read-only first).** Check repo files (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursorrules`, `.cursor/rules/`, `.github/copilot-instructions.md`) and global files (`~/.claude/CLAUDE.md`, `~/.gemini/GEMINI.md`, `~/.codex/AGENTS.md`, plus harness-specific global rule paths). Note symlinks (resolve target so you edit the canonical file without breaking the symlink), existing `## Testing` or workflow sections, managed fences (`<!-- reporig:start -->` ... `<!-- reporig:end -->`), existing testbotpro rules (avoid duplicates), and existing hook configs (`.claude/settings.json`, `.agents/hooks.json`, `.cursor/hooks.json`, `.git/hooks/`, `.husky/`, `lefthook.yml`).
   - **Step 2: Recommend scope (repo vs. global) and exact placement.** Present a concise recommendation before editing:
     - **Scope:** explain tradeoffs (repo shares the rule with collaborators and every agent working in this repository; global applies across personal projects without editing team repos or when outside a repo) and recommend a default based on findings.
     - **Placement:** specify the exact file path, whether to merge into an existing `## Testing` / workflow section or add a new `## Testing` section, keep edits outside managed fences (`reporig`), and preserve symlinks.
     - **Canonical rule content (4 lines):**
       ```markdown
       ## Testing
       - Use the `testbotpro` skill to author and update unit, property, and E2E tests (never hand-write tests against the implementation).
       - Run it after implementing a plan or code change, deriving specs from the plan, task, PR, or docs rather than the code.
       - Treat failing generated tests as candidate bugs to triage; never weaken assertions to make a suite pass.
       - Commit generated tests (and remove obsolete ones) so they run in your normal test command.
       ```
     - Show the exact proposed snippet/diff and wait for user approval before writing.
   - **Step 3: Apply the confirmed rules edit.** Apply only what the user approved; if rules are already present and current, report that no edit is needed.
   - **Step 4: Offer the optional post-change stop hook.** Ask if the user wants to wire `stop-testbotpro.mjs` (opt-in, never write without confirmation):
     - Briefly explain what it does: detects changed source files after a turn or commit and nudges the agent to run `testbotpro` (no API key, never auto-generates tests).
     - Resolve the script path in priority order (always invoked via `node <path>`, never bare path):
       1. `node_modules/testbotpro/harness/claude/hooks/stop-testbotpro.mjs` if installed locally in the project,
       2. global npm install path if present and user chose global scope,
       3. copy `scripts/stop-testbotpro.mjs` from this skill directory into `.testbotpro/hooks/stop-testbotpro.mjs` (for repo hooks) or `~/.config/testbotpro/hooks/stop-testbotpro.mjs` (for global hooks) when `testbotpro` is not in `node_modules`.
     - Show the exact merged config for the detected harness (Claude Code `.claude/settings.json`, Antigravity `.agents/hooks.json`, Cursor `.cursor/hooks.json`, or Git hook with `--plain`), preserving all existing hook entries and avoiding duplicates. Wait for confirmation, then write and verify JSON validity.
4. Mirror `skills/testbotpro/` identically to `.agents/skills/testbotpro/`.

- [ ] **Step 5: GREEN + REFACTOR (Skill TDD verification + unit tests)**

1. Run `pnpm exec vitest run test/version.test.ts` and confirm PASS.
2. Re-run the fresh subagent scenario from Step 1 WITH the updated `skills/testbotpro/SKILL.md` and `skills/testbotpro/references/init.md`. Verify the agent:
   - routes to `references/init.md` instead of running Steps 0 to 5,
   - inspects repo + global files and notices the symlink + `reporig` fence + existing `## Testing` section,
   - recommends repo vs. global with tradeoffs and exact placement outside the fence,
   - asks confirmation before editing,
   - offers the optional stop hook using the bundled script fallback and preserving existing `.claude/settings.json` hooks.
3. If any loophole or ambiguity appears, tighten `references/init.md`, re-mirror to `.agents/skills/testbotpro/`, and re-verify.

- [ ] **Step 6: Run full checks and commit Task 2**

Run: `pnpm exec vitest run test/version.test.ts test/skill.frontmatter.test.ts && pnpm lint && pnpm typecheck`
Expected: PASS.

```bash
git add skills/testbotpro .agents/skills/testbotpro test/version.test.ts
git commit -m "feat(skill): add /testbotpro init setup flow and bundled stop hook (TJ-2278)"
```

---

### Task 3: Update README and Getting Started docs + regenerate site artifacts

**Files:**
- Modify: `README.md:111-175,245-260`
- Modify: `site/getting-started.html:90-118,223-240`
- Modify: `site/getting-started.md:18-45,104-120`
- Regenerate via `pnpm site:agents`: `site/llms.txt`, `site/sitemap.md`, `site/sitemap.xml` (if updated)

**Interfaces:**
- Consumes: `/testbotpro init` command name and behavior from Tasks 1 and 2
- Produces: Synchronized `README.md`, `site/getting-started.html`, `site/getting-started.md`, and regenerated `site/` agent-readable artifacts.

- [ ] **Step 1: Update `README.md`**

- Under `## Install the skill` and `## Quickstart (no key, in-agent)` Step 2:
  - Lead with running `/testbotpro init` in your coding agent (or asking `"run testbotpro init"` in agents without slash commands) right after `npx testbotpro install`, noting that it inspects your `AGENTS.md` / `CLAUDE.md`, recommends repo vs. global placement, and optionally sets up the post-change stop hook.
  - Under `### 1. Recommended agent rules`, mention `/testbotpro init` as the automatic way to add and place the rules, while keeping the 4-line `## Testing` snippet directly below for manual copy-paste.

- [ ] **Step 2: Update `site/getting-started.html` and `site/getting-started.md` in parity**

- Update Step 2 (`2. Wire it into AGENTS.md or CLAUDE.md`) in both `site/getting-started.html` and `site/getting-started.md` to lead with `/testbotpro init` (in a copyable `.cli` block in HTML and fenced block in Markdown), explaining that your coding agent inspects your existing `AGENTS.md` / `CLAUDE.md`, recommends repo vs. global placement, and optionally wires the post-change stop hook, while keeping the 4-line `## Testing` rule snippet available for manual setup (and referencing `/testbotpro init` in `How it activates`).
- Keep HTML and Markdown content in parity.

- [ ] **Step 3: Regenerate and verify site agent-readable artifacts and full verification suite**

Run:
```bash
pnpm site:agents
pnpm site:agents:check
pnpm check:agent-readability
pnpm lint
pnpm typecheck
pnpm test:unit
```
Expected: All commands exit `0` with zero drift, lint, type, or test failures.

- [ ] **Step 4: Commit Task 3**

```bash
git add README.md site/
git commit -m "docs: document /testbotpro init onboarding step in README and getting started (TJ-2278)"
```
