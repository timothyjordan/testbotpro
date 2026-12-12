# Post-Install Prompt and `/testbotpro init` Setup Flow Design

**Linear:** TJ-2278

## Intent and Why

Running `npx testbotpro install` installs the `testbotpro` skill, but a skill description alone only nudges a coding agent opportunistically. Today, users have to notice Step 2 in the README or docs and manually copy-paste a 4-line `## Testing` rule into `AGENTS.md` or `CLAUDE.md` (and separately wire an optional stop hook).

Prompting the user right after install to run `/testbotpro init`, and adding that `init` workflow to the `testbotpro` skill, turns setup into a guided two-step flow. Because the user's own coding agent runs `/testbotpro init`, it can inspect existing repo and global agent instruction files, recommend whether to add the rules in the repo or globally, integrate them cleanly into the existing file structure, and optionally wire the post-change stop hook.

## Goals, Non-Goals, and Anti-Goals

- **Goals:**
  - Print a concise post-install next-step message after `npx testbotpro install` (and `testbotpro skill` / `skill add` / `skill install`) exits `0`, prompting the user to run `/testbotpro init` (with a natural-language fallback like `"run testbotpro init"` for agents without slash commands).
  - Suppress the post-install message on non-zero exits or when `--json` is passed to `npx skills`, so machine-readable output is never corrupted.
  - Add a short **Setup (`/testbotpro init`)** trigger section in `skills/testbotpro/SKILL.md` (and mention `/testbotpro init` in the skill `description` while staying under 1024 characters and YAML-valid) that routes setup invocations to `skills/testbotpro/references/init.md`.
  - Author `skills/testbotpro/references/init.md` so the agent:
    1. Inspects repo instruction files (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursorrules`, `.cursor/rules/`, `.github/copilot-instructions.md`) and global instruction files (`~/.claude/CLAUDE.md`, `~/.gemini/GEMINI.md`, `~/.codex/AGENTS.md`, etc.), noting symlinks, existing `## Testing` or workflow sections, managed fences (such as `<!-- reporig:start -->`), and any existing testbotpro rules.
    2. Recommends **repo vs. global** placement (with clear tradeoffs and a concrete default based on what it found) and **exact insertion/merge placement** (merging into an existing testing/workflow section rather than duplicating headings, editing symlink targets, and staying outside managed blocks).
    3. Shows the exact proposed edit and waits for user confirmation before modifying any file.
    4. Offers (opt-in) to wire the optional post-change stop hook (`stop-testbotpro.mjs`) for the user's harness (Claude Code `.claude/settings.json`, Antigravity `.agents/hooks.json`, Cursor `.cursor/hooks.json`, or Git hooks), resolving the script path from `node_modules/testbotpro/...`, a global install, or the bundled copy in the skill directory, merging cleanly into existing hook configs, and confirming before writing.
  - Bundle `skills/testbotpro/scripts/stop-testbotpro.mjs` in byte-parity with `harness/claude/hooks/stop-testbotpro.mjs`, mirror all files in `skills/testbotpro/` to `.agents/skills/testbotpro/`, and guard both with tests in `test/version.test.ts`.
  - Update `README.md`, `site/getting-started.html`, `site/getting-started.md`, and regenerate `site/llms.txt`, `site/sitemap.md`, and `site/sitemap.xml` via `pnpm site:agents`.
  - Verify the skill additions with `writing-skills` TDD scenarios (RED baseline -> GREEN with skill -> REFACTOR).
- **Non-goals:**
  - Adding a separate `testbotpro init` CLI subcommand that edits `AGENTS.md` / `CLAUDE.md` directly.
  - Creating a second `testbotpro-init` skill.
  - Changing the runtime behavior of `harness/claude/hooks/stop-testbotpro.mjs`.
  - Auto-editing user instruction files or hooks without confirmation.
- **Anti-goals:**
  - Printing the next-step message when `npx skills` fails or when `--json` is passed.
  - Bloating `SKILL.md` with full one-time setup prose on every test-generation run.
  - Overwriting or duplicating existing hooks, headings, or `reporig`-managed fences during `/testbotpro init`.
  - Letting `skills/testbotpro/`, `.agents/skills/testbotpro/`, and `harness/claude/hooks/stop-testbotpro.mjs` drift out of sync.

## Constraints

- `skills/testbotpro/SKILL.md` frontmatter must remain valid for strict YAML parsers (`description` <= 1024 chars, no unquoted `: ` or ` #`), with `metadata.version` synced to `package.json`.
- `skills/testbotpro/` and `.agents/skills/testbotpro/` must remain byte-identical across all files (`SKILL.md`, `references/init.md`, `scripts/stop-testbotpro.mjs`).
- `skills/testbotpro/scripts/stop-testbotpro.mjs` must remain byte-identical to `harness/claude/hooks/stop-testbotpro.mjs`.
- `site/getting-started.html` and `site/getting-started.md` must stay in parity; run `pnpm site:agents`, `pnpm site:agents:check`, and `pnpm check:agent-readability`.
- Apache-2.0 license only; plain, direct English with no em dashes or spaced hyphens as sentence punctuation.
- `pnpm lint`, `pnpm typecheck`, and `pnpm test:unit` must pass before committing.

## Approaches Considered

1. **Approach 1 (Chosen): Progressive-disclosure `init` inside the `testbotpro` skill.**
   - Print the post-install prompt from `src/skill/shim.ts` on successful install/add. Add a short Setup trigger in `skills/testbotpro/SKILL.md` pointing to `references/init.md`, and bundle `scripts/stop-testbotpro.mjs` inside `skills/testbotpro/`.
   - *Tradeoffs:* Keeps one skill install (`npx testbotpro install`), avoids adding setup token overhead to every test run, and makes optional hook wiring work even when `testbotpro` is not in `node_modules`. Adds two small parity assertions in `test/version.test.ts`.
2. **Approach 2: Everything inline in `skills/testbotpro/SKILL.md`.**
   - Simpler single-file layout, but bloats `SKILL.md` by ~80 to 120 lines on every testing run and leaves `npx`-only users without a local copy of `stop-testbotpro.mjs`.
3. **Approach 3: Separate `testbotpro-init` skill.**
   - Gives a dedicated slash command without arguments, but permanently clutters every user's skill list with a one-time setup skill and changes the single-skill `npx skills add --skill testbotpro` contract.

**Why Approach 1:** Keeps everything under the single `testbotpro` skill, keeps everyday testing context lean, and makes optional stop-hook wiring work cleanly for `npx testbotpro install` users.

## Decided Behavior

### 1. Post-Install Prompt (`src/skill/shim.ts`)

- Add a helper to format the next-step message, prompting the user to run `/testbotpro init` in their coding agent (or ask `"run testbotpro init"` in agents without slash commands) to inspect `AGENTS.md` / `CLAUDE.md`, recommend repo vs. global placement, and optionally wire the post-change stop hook.
- Print it after `runInstallShim` exits `0`, and after `runSkillShim` exits `0` when `action` is `'install'` or `'add'`.
- Do not print when the command returns a non-zero exit code, or when `opts.extraArgs` contains `--json`.
- Accept an injectable `log` dependency on `runSkillShim` (matching `runInstallShim`) for deterministic unit tests.

### 2. Skill Setup Flow (`skills/testbotpro/`)

- **`skills/testbotpro/SKILL.md`:**
  - Update `description` to mention `/testbotpro init` / wiring testbotpro into `AGENTS.md` or `CLAUDE.md` (strict YAML-safe, <= 1024 chars).
  - Add a brief `## Setup (\`/testbotpro init\`)` section near the top telling the agent that when invoked with `init` (or asked to set up or wire testbotpro into agent instructions or hooks), it must read `references/init.md` in the skill directory and follow that setup workflow instead of running Steps 0 to 5.
- **`skills/testbotpro/references/init.md`:**
  - Structured 4-step interactive setup:
    1. **Inspect existing instruction files** (repo and global, detecting symlinks, existing `## Testing` / workflow sections, managed fences like `reporig`, and existing testbotpro mentions).
    2. **Recommend scope and placement** (repo vs. global tradeoffs and concrete recommendation, exact file and merge location, canonical 4-line testbotpro testing rule adapted cleanly to the file's style without duplicating headings or editing inside managed blocks).
    3. **Confirm and apply** (show the exact proposed diff/section and wait for user approval before writing).
    4. **Offer the optional post-change stop hook** (explain what `stop-testbotpro.mjs` does, detect harness config such as `.claude/settings.json`, `.agents/hooks.json`, `.cursor/hooks.json`, or Git hooks, locate or copy `stop-testbotpro.mjs` from `node_modules/testbotpro/...`, global install, or the bundled `scripts/stop-testbotpro.mjs`, show the exact merged hook config without clobbering existing entries, and confirm before writing).
- **`skills/testbotpro/scripts/stop-testbotpro.mjs`:**
  - Byte-identical copy of `harness/claude/hooks/stop-testbotpro.mjs` (invoked via `node ...`, never bare executable path).
- **Sync:** Mirror `skills/testbotpro/` identically to `.agents/skills/testbotpro/`.

### 3. Documentation and Site

- Update Step 2 in `README.md`, `site/getting-started.html`, and `site/getting-started.md` to lead with `/testbotpro init` (keeping the 4-line manual snippet as a fallback or reference).
- Regenerate `site/llms.txt`, `site/sitemap.md`, and `site/sitemap.xml` via `pnpm site:agents`.

## Left to the Builder

- Exact wording polish of the post-install CLI message and `references/init.md` (refined via `writing-skills` RED/GREEN/REFACTOR testing).
- Exact helper names and unit/E2E test structure across `test/skill.shim.test.ts`, `test/harness.e2e.test.ts`, and `test/version.test.ts`.
