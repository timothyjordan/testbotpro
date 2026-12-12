# Initializing `testbotpro` (`/testbotpro init`)

Use this workflow when the user runs `/testbotpro init` (or asks to wire `testbotpro` into `AGENTS.md`, `CLAUDE.md`, global agent rules, or hooks). Do not run Steps 0 to 5 of `SKILL.md` during setup, and do not add `testbotpro` to `package.json` unless the user asks for it.

Follow these four steps in order.

## Step 1: Inspect existing rules and hooks (read-only)

Inspect both the current repository (if inside one) and the user's global agent instruction files before recommending anything:

1. **Repo instruction files** (check which exist in the repo root):
   - `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursorrules`, `.cursor/rules/`, `.github/copilot-instructions.md`
   - Check whether any file is a symlink (for example, `CLAUDE.md` -> `AGENTS.md`). Always edit the canonical target file so you never break a symlink or duplicate rules.
2. **Global instruction files** (check those relevant to the user's coding agent):
   - `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`, `~/.gemini/GEMINI.md`, `~/.agents/AGENTS.md`
3. **Existing structure inside candidate files:**
   - Look for an existing `## Testing` or workflow section to merge into rather than creating a duplicate heading.
   - Look for managed fences (such as `<!-- reporig:start -->` ... `<!-- reporig:end -->`). Place edits outside managed blocks so future syncs do not overwrite them.
   - Check whether `testbotpro` rules already exist (if all four core rules below are already present, report that no rules edit is needed).
4. **Existing hook configs and `stop-testbotpro.mjs` availability:**
   - Check `.claude/settings.json` (and `~/.claude/settings.json`), `.agents/hooks.json`, `.cursor/hooks.json`, and Git hooks (`.git/hooks/pre-commit`, `.husky/`, `lefthook.yml`).
   - Check whether `node_modules/testbotpro/harness/claude/hooks/stop-testbotpro.mjs` exists locally.

## Step 2: Recommend scope and exact placement, then wait for confirmation

Before editing any file, present one concise proposal covering:

1. **Scope recommendation (repo vs. global):**
   - Explain the tradeoff in two lines: **repo** shares the rule with collaborators and every agent working on this codebase; **global** applies `testbotpro` across all personal projects without touching team repositories (or when no repo is open).
   - State a concrete recommendation based on what you found (default to **repo** inside a git project with existing repo rules, or **global** if the user is outside a repo or prefers personal defaults).
2. **Exact file and placement:**
   - Name the canonical file path (noting symlinks, such as editing `AGENTS.md` when `CLAUDE.md` symlinks to it).
   - State whether you will merge into an existing section or add a new `## Testing` section, explicitly outside any managed fence (such as `<!-- reporig:start -->` ... `<!-- reporig:end -->`).
3. **Exact proposed rules block** (adapt heading level or list formatting to match the file, preserving all four rules):

```markdown
## Testing
- Use the `testbotpro` skill to author and update unit, property, and E2E tests (never hand-write tests against the implementation).
- Run it after implementing a plan or code change, deriving specs from the plan, task, PR, or docs rather than the code.
- Treat failing generated tests as candidate bugs to triage; never weaken assertions to make a suite pass.
- Commit generated tests (and remove obsolete ones) so they run in your normal test command.
```

Ask the user to confirm the scope and edit (and let them switch between repo and global if they prefer). Wait for confirmation before writing.

## Step 3: Apply the confirmed rules edit

Apply only the confirmed edit to the canonical target file. Do not touch other files or break symlinks. If the rules were already present and complete, confirm that nothing needed to change.

## Step 4: Offer the optional post-change stop hook

After handling the rules file, offer to wire the optional `stop-testbotpro.mjs` hook (opt-in; never edit hook configs without explicit confirmation):

1. **Explain what it actually does:** `stop-testbotpro.mjs` is a lightweight local Node script (no API key, never generates tests itself). It runs `git diff` on changed source files and prints a one-turn nudge reminding the agent to run the `testbotpro` skill before wrapping up.
2. **Resolve the script path by hook scope** (always invoke through `node <path>`, never as a bare executable path):
   - **For a repo hook:** if `node_modules/testbotpro/harness/claude/hooks/stop-testbotpro.mjs` exists in the repo, use that path; otherwise copy `scripts/stop-testbotpro.mjs` from this skill directory into a tracked repo path (for example `.testbotpro/hooks/stop-testbotpro.mjs`, or `scripts/stop-testbotpro.mjs` if `.testbotpro/` is gitignored) so the hook works with zero extra npm dependencies.
   - **For a global hook:** never point at a repo-relative `node_modules/` path. If a global `testbotpro` npm install exists, use the absolute path to its `harness/claude/hooks/stop-testbotpro.mjs`; otherwise copy `scripts/stop-testbotpro.mjs` from this skill directory to `~/.config/testbotpro/hooks/stop-testbotpro.mjs` and write the expanded absolute path in JSON (do not rely on shell tilde expansion).
3. **Match the user's harness and preserve existing hooks:** Show the exact merged config before writing, keeping all existing hooks intact and avoiding duplicate entries:
   - **Claude Code (`.claude/settings.json` or `~/.claude/settings.json`):** append a `Stop` entry `{ "hooks": [{ "type": "command", "command": "node <script-path>" }] }` to `hooks.Stop`.
   - **Antigravity (`.agents/hooks.json`):** add `"testbotpro": { "Stop": [{ "type": "command", "command": "node <path-relative-to-.agents-or-abs> --format antigravity" }] }` (note: Antigravity executes hooks with `cwd` set to `.agents/`, so a repo-root path like `.testbotpro/hooks/stop-testbotpro.mjs` is `../.testbotpro/hooks/stop-testbotpro.mjs`).
   - **Cursor (`.cursor/hooks.json`):** append `{ "command": "node <script-path> --format cursor" }` to `hooks.stop` (keep `"version": 1`).
   - **Generic Git hook (`.git/hooks/pre-commit`, Husky, or lefthook):** run `node <script-path> --plain` (set `TESTBOTPRO_BASE_REF=origin/main` for pre-push). If creating `.git/hooks/pre-commit` from scratch, start it with `#!/bin/sh` and make it executable (`chmod +x .git/hooks/pre-commit`).
4. **Confirm and write:** Wait for user approval, copy the bundled script if needed, merge the hook config, and validate that any edited JSON parses cleanly.
