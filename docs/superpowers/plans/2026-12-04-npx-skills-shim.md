# Migrate Skill Installer to `npx skills` Shim Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the custom 9-file skill installer with a thin `npx skills` shim (`testbotpro install`, `testbotpro -g install`, and `testbotpro skill [action]`), remove `prompts`, and update docs and site pages.

**Architecture:** Introduce `src/skill/shim.ts` with pure argument building (`buildSkillsArgs`) and injected command runners (`runSkillShim`, `runInstallShim`) wired into `src/cli.ts` with root and subcommand `-g, --global` support. Delete the old `src/skill/*` modules (keeping `src/skill/frontmatter.ts` for `test/version.test.ts`), remove `prompts` from `package.json`, and test CLI end-to-end behavior offline via `PATH`-stubbed `npx` and `npm`.

**Tech Stack:** TypeScript (ESM, Node 22+), Vitest, Commander, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-04-npx-skills-shim-design.md`

## Global Constraints

- Always pass `--skill testbotpro` on `npx -y skills add timothyjordan/testbotpro --skill testbotpro`.
- Never hit the network in unit or E2E tests (use injected runners or `PATH`-stubbed `npx`/`npm`).
- Update `pnpm-lock.yaml` via `pnpm install` (never hand-edit lockfiles).
- Regenerate `site/*.md`, `site/llms.txt`, and `site/sitemap.md` via `pnpm site:agents` (never hand-edit generated files).
- Keep `SKILL.md` and `.agents/skills/testbotpro/SKILL.md` identical and `test/version.test.ts` green.
- License is Apache-2.0; prose uses plain, direct English with no em dashes or spaced hyphens.
- Pre-commit checks: `pnpm lint`, `pnpm typecheck`, `pnpm test:unit` must be green.

## Review Focus

1. `testbotpro -g install` and `testbotpro install -g`: both flag placements must run `npm install -g testbotpro` followed by `npx -y skills add timothyjordan/testbotpro --skill testbotpro -g` (tested in Tasks 1 and 2).
2. `testbotpro -g install` when `npm install -g testbotpro` exits non-zero: must stop immediately, propagate the non-zero exit code, and never invoke `npx skills` (tested in Task 1).
3. `testbotpro install` without `-g`: must invoke `npx -y skills add timothyjordan/testbotpro --skill testbotpro` directly without running `npm install -g` or passing `-g` (tested in Tasks 1 and 2).
4. `testbotpro skill <unknown-action>`: must throw a clear error listing valid actions instead of calling `npx` (tested in Task 1).
5. `testbotpro skill check` and `testbotpro skill update`: must invoke `npx -y skills check` / `npx -y skills update` without injecting `timothyjordan/testbotpro` or `--skill testbotpro` (tested in Task 1).

---

### Task 1: Implement `src/skill/shim.ts` with unit tests

**Files:**
- Create: `src/skill/shim.ts`
- Test: `test/skill.shim.test.ts`

**Interfaces:**
- Consumes: `NAME` from `src/version.ts` (`'testbotpro'`).
- Produces:
  - `export type SkillShimAction = 'install' | 'add' | 'remove' | 'uninstall' | 'check' | 'update' | 'list';`
  - `export interface SkillShimOptions { global?: boolean; agent?: string[]; yes?: boolean; extraArgs?: string[]; }`
  - `export type CommandRunner = (cmd: string, args: string[]) => Promise<number>;`
  - `export function normalizeSkillAction(raw?: string): SkillShimAction;`
  - `export function buildSkillsArgs(action: SkillShimAction, opts: SkillShimOptions): string[];`
  - `export function runSkillShim(action: SkillShimAction, opts: SkillShimOptions, deps?: { run?: CommandRunner }): Promise<number>;`
  - `export function runInstallShim(opts: SkillShimOptions, deps?: { run?: CommandRunner; log?: (msg: string) => void }): Promise<number>;`

- [ ] **Step 1: Write failing unit tests in `test/skill.shim.test.ts`**

Create `test/skill.shim.test.ts` testing:
- `normalizeSkillAction`: defaults `undefined` to `'install'`, accepts `'install' | 'add' | 'remove' | 'uninstall' | 'check' | 'update' | 'list'`, throws on unknown action (e.g. `'bogus'`).
- `buildSkillsArgs`:
  - `'install'` and `'add'` -> `['-y', 'skills', 'add', 'timothyjordan/testbotpro', '--skill', 'testbotpro']` plus `-g`, `-a <agent>` (repeatable), `-y`, and `extraArgs`.
  - `'remove'` and `'uninstall'` -> `['-y', 'skills', 'remove', 'testbotpro']` plus `-g`, `-a <agent>`, `-y`, and `extraArgs`.
  - `'check'` -> `['-y', 'skills', 'check', ...extraArgs]` (no repo or `--skill`).
  - `'update'` -> `['-y', 'skills', 'update', ...extraArgs]` (no repo or `--skill`).
  - `'list'` -> `['-y', 'skills', 'list', ...(global ? ['-g'] : []), ...agentFlags, ...extraArgs]`.
- `runInstallShim`:
  - `global: false` calls only `npx` with `['-y', 'skills', 'add', 'timothyjordan/testbotpro', '--skill', 'testbotpro']` and never calls `npm`.
  - `global: true` calls `npm` with `['install', '-g', 'testbotpro']`, then `npx` with `['-y', 'skills', 'add', 'timothyjordan/testbotpro', '--skill', 'testbotpro', '-g']`.
  - `global: true` when `npm` returns exit code `1` returns `1` and does NOT call `npx`.
- `runSkillShim`:
  - delegates to `npx` with `buildSkillsArgs` and returns its exit code without ever calling `npm`, even when `global: true`.

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm exec vitest run test/skill.shim.test.ts`
Expected: FAIL (cannot resolve `../src/skill/shim.js`).

- [ ] **Step 3: Implement `src/skill/shim.ts`**

Implement `SKILLS_REPO = 'timothyjordan/testbotpro'`, `SKILL_NAME = 'testbotpro'`, `normalizeSkillAction`, `buildSkillsArgs`, `spawnCommand` (using `node:child_process` `spawn` with `stdio: 'inherit'`, `.cmd` suffix on `win32` for `npm`/`npx`), `runSkillShim`, and `runInstallShim`.

- [ ] **Step 4: Run tests, typecheck, and lint**

Run: `pnpm exec vitest run test/skill.shim.test.ts && pnpm typecheck && pnpm lint`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit**

```bash
git add src/skill/shim.ts test/skill.shim.test.ts
git commit -m "feat(skill): add npx skills shim for install and skill commands"
```

---

### Task 2: Wire `src/cli.ts`, remove old installer and `prompts`, and update `test/harness.e2e.test.ts`

**Files:**
- Modify: `src/cli.ts:1-35,337-420`
- Delete: `src/skill/registry.ts`, `src/skill/detect.ts`, `src/skill/plan.ts`, `src/skill/run.ts`, `src/skill/install.ts`, `src/skill/prompt.ts`, `src/skill/source.ts`, `src/skill/fsFacade.ts`
- Delete: `test/skill.registry.test.ts`, `test/skill.detect.test.ts`, `test/skill.plan.test.ts`, `test/skill.run.test.ts`, `test/skill.install.test.ts`, `test/skill.integration.test.ts`, `test/skill.source.test.ts`, `test/skill.fakeFs.ts`
- Modify: `package.json`, `pnpm-lock.yaml` (via `pnpm install`)
- Modify: `test/harness.e2e.test.ts`

**Interfaces:**
- Consumes: `normalizeSkillAction`, `runInstallShim`, `runSkillShim` from `src/skill/shim.ts`.
- Produces: CLI commands `testbotpro [-g] install [-g] [-a <agent>] [-y] [extra...]` and `testbotpro [-g] skill [action] [-g] [-a <agent>] [-y] [extra...]`.

- [ ] **Step 1: Update `test/harness.e2e.test.ts` for offline `PATH`-stubbed shim E2E tests**

Keep the `capabilities` E2E describe block intact (all 4 runtime harnesses + `unknown`).
Replace the second describe block with offline `PATH`-stubbed CLI E2E tests that place tiny executable `npx` and `npm` scripts in a temp `bin/` prepended to `PATH` (recording their invocations to a JSONL log file), verifying:
- `testbotpro install` -> invokes only `npx -y skills add timothyjordan/testbotpro --skill testbotpro` (no `npm`).
- `testbotpro -g install` -> invokes `npm install -g testbotpro`, then `npx -y skills add timothyjordan/testbotpro --skill testbotpro -g`.
- `testbotpro install -g` -> same two invocations as `testbotpro -g install`.
- `testbotpro skill -a <harness> -y` for each of the 4 runtime harnesses (`claude-code`, `antigravity`, `codex`, `cursor`) -> invokes `npx -y skills add timothyjordan/testbotpro --skill testbotpro -a <harness> -y`.
- `testbotpro skill remove -g -y` -> invokes `npx -y skills remove testbotpro -g -y`.
- `testbotpro skill check` -> invokes `npx -y skills check`.

- [ ] **Step 2: Run `test/harness.e2e.test.ts` to verify the new shim E2E tests fail**

Run: `pnpm exec vitest run test/harness.e2e.test.ts`
Expected: FAIL (`src/cli.ts` still runs the old installer and rejects `-g` before `install`).

- [ ] **Step 3: Wire `src/cli.ts` to `src/skill/shim.ts`, delete old `src/skill/*` and old tests, and drop `prompts`**

- In `src/cli.ts`:
  - Add `.option('-g, --global', 'install globally (for install: also runs npm install -g testbotpro)')` on root `program`.
  - Replace the `skill` and `install` command registrations to accept `-g, --global`, `-a, --agent <name>` (repeatable), `-y, --yes`, and `.allowUnknownOption(true)` with `[args...]` pass-through, computing `global: Boolean(opts.global || program.opts().global)` and calling `runSkillShim` / `runInstallShim` (setting `process.exitCode` on non-zero return).
- Delete the 8 obsolete `src/skill/*.ts` files (keep `src/skill/frontmatter.ts` and `src/skill/shim.ts`) and the 8 obsolete `test/skill.*.test.ts` / `test/skill.fakeFs.ts` files (keep `test/skill.frontmatter.test.ts` and `test/skill.shim.test.ts`).
- Remove `prompts` from `dependencies` and `@types/prompts` from `devDependencies` in `package.json`, then run `pnpm install` to update `pnpm-lock.yaml`.

- [ ] **Step 4: Run tests, typecheck, and lint**

Run: `pnpm exec vitest run test/skill.shim.test.ts test/harness.e2e.test.ts test/version.test.ts && pnpm typecheck && pnpm lint`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "refactor(skill): replace custom skill installer with npx skills shim"
```

---

### Task 3: Update docs and `site/`, regenerate site artifacts, and run full verification

**Files:**
- Modify: `README.md:96-126`
- Modify: `site/getting-started.html:240-248`
- Modify: `harness/antigravity/README.md:54-63`
- Modify: `AGENTS.md` (remove `.agents/references/skill-installer.md` line)
- Delete: `.agents/references/skill-installer.md`
- Regenerate: `site/*.md`, `site/llms.txt`, `site/sitemap.md` (via `pnpm site:agents`)

**Interfaces:**
- Consumes: Final CLI syntax from Task 2 (`npx testbotpro install`, `npx testbotpro -g install`, `npx testbotpro skill [add|remove|check|update|list]`).
- Produces: Updated docs and in-sync agent-readable site artifacts.

- [ ] **Step 1: Update `README.md`, `site/getting-started.html`, `harness/antigravity/README.md`, and `AGENTS.md`, and delete `.agents/references/skill-installer.md`**

- `README.md` ("Install the skill" section): document `npx testbotpro install` (delegates to `npx skills add timothyjordan/testbotpro --skill testbotpro`, works in read-only VMs), `npx testbotpro -g install` (also installs the CLI globally via `npm install -g testbotpro` and installs the skill globally), and `npx testbotpro skill [add|remove|check|update|list]`.
- `site/getting-started.html` ("3. Install the skill everywhere"): update copy and commands to show `npx testbotpro install`, `npx testbotpro -g install`, and `npx testbotpro skill check`, noting delegation to `npx skills` across 75+ coding agents.
- `harness/antigravity/README.md` ("Skill installation"): update to `npx testbotpro install` (or `npx -y testbotpro skill -g` for persistent `~/.gemini/skills` on remote VMs, powered by `npx skills`).
- Delete `.agents/references/skill-installer.md` and remove its line from `AGENTS.md` Context map.

- [ ] **Step 2: Regenerate site agent-readable artifacts**

Run: `pnpm site:agents`
Expected: regenerates `site/*.md`, `site/llms.txt`, `site/sitemap.md` cleanly.

- [ ] **Step 3: Run full verification suite**

Run:
```bash
diff -u SKILL.md .agents/skills/testbotpro/SKILL.md
pnpm lint && pnpm typecheck && pnpm test:unit && pnpm site:agents:check && pnpm check:agent-readability
```
Expected: empty diff; lint, typecheck, full unit/E2E test suite, and both site checks pass with exit code 0.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "docs: update README, site, and harness docs for npx skills shim"
```
