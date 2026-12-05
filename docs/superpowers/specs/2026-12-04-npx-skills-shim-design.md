# Migrate Skill Installer to `npx skills` Shim Design

## Intent and Why

`testbotpro` currently maintains a 9-file custom skill installer (`src/skill/*`) with its own agent registry, filesystem planner, and interactive `prompts` picker. Maintaining per-agent paths across dozens of coding agents duplicates what `npx skills` (`vercel-labs/skills`, MIT) already does across 75+ agents, and bypasses the `skills.sh` ecosystem and leaderboard.

Replacing the custom installer with a thin CLI shim keeps the branded `npx testbotpro install` and `testbotpro skill` commands while delegating skill management to `npx -y skills add timothyjordan/testbotpro --skill testbotpro` so installs register on `skills.sh` and support every agent `npx skills` supports.

## Goals, Non-Goals, and Anti-Goals

- **Goals:**
  - Replace the custom `src/skill/` engine with a thin shim (`src/skill/shim.ts`) that delegates to `npx -y skills ...`.
  - Keep `testbotpro install` as the branded one-liner:
    - Without `-g` / `--global`: runs `npx -y skills add timothyjordan/testbotpro --skill testbotpro` (no `npm install -g`, so it works in read-only VMs and containers).
    - With `-g` / `--global` (supporting both `testbotpro -g install` and `testbotpro install -g`): runs `npm install -g testbotpro` first, then `npx -y skills add timothyjordan/testbotpro --skill testbotpro -g`.
  - Keep `testbotpro skill [action]` delegating to `npx -y skills`:
    - `install` / `add` (default): `npx -y skills add timothyjordan/testbotpro --skill testbotpro`
    - `remove` / `uninstall`: `npx -y skills remove testbotpro`
    - `check`: `npx -y skills check`
    - `update`: `npx -y skills update`
    - `list`: `npx -y skills list`
  - Forward standard flags (`-g`/`--global`, `-a`/`--agent <name>`, `-y`/`--yes`, plus pass-through args) to `npx skills`.
  - Delete obsolete custom installer files (`src/skill/registry.ts`, `detect.ts`, `plan.ts`, `run.ts`, `install.ts`, `prompt.ts`, `source.ts`, `fsFacade.ts`) and remove `prompts` and `@types/prompts` from `package.json` (regenerating `pnpm-lock.yaml` via `pnpm install`).
  - Update docs and marketing site (`README.md`, `site/index.html`, `site/getting-started.html`, `site/how-it-works.html`, regenerated `site/*.md`, `harness/antigravity/README.md`, `.agents/references/skill-installer.md`, `AGENTS.md`).
  - Keep `test/version.test.ts` guarding `SKILL.md` `metadata.version` sync with `package.json`, and update `test/harness.e2e.test.ts` to cover the 4 runtime harnesses (`capabilities` + stubbed `npx`/`npm` shim execution without hitting the network in CI).
- **Non-goals:**
  - Changing `harness/common/capabilities.json` or runtime subagent isolation.
  - Modifying `reporig` or `.agents/skills/` vendored packs.
  - Bumping the npm version or publishing a release.
- **Anti-goals:**
  - Hitting the network during unit or E2E tests (tests must stub `npx` / `npm` via `PATH` or injected runner).
  - Running `npx skills add timothyjordan/testbotpro` without `--skill testbotpro` (always pin `--skill testbotpro` as belt-and-suspenders alongside root `SKILL.md`).
  - Hand-editing `pnpm-lock.yaml` or generated `site/*.md` files.

## Constraints

- `package.json` `prompts` removal must update `pnpm-lock.yaml` via `pnpm install` (never hand-edited).
- `site/` HTML edits must be followed by `pnpm site:agents` and verified with `pnpm site:agents:check` and `pnpm check:agent-readability`.
- `SKILL.md` and `.agents/skills/testbotpro/SKILL.md` stay in sync, and `test/version.test.ts` remains green.
- License is Apache-2.0 (`vercel-labs/skills` is MIT; no copyleft dependency or reference).
- Pre-commit checks: `pnpm lint`, `pnpm typecheck`, `pnpm test:unit` must be green.

## Approaches Considered

- **Approach A (Chosen): Thin `npx skills` shim with `-g` global CLI opt-in.**
  - `testbotpro install` runs `npx -y skills add timothyjordan/testbotpro --skill testbotpro`; `testbotpro -g install` (and `testbotpro install -g`) also runs `npm install -g testbotpro` before the global skill install. `testbotpro skill [action]` delegates to `npx -y skills`. Delete `src/skill/*` and `prompts`.
  - *Trade-offs:* Keeps the branded install command, earns `skills.sh` leaderboard installs, works on read-only VMs by default, and supports global CLI install on `-g`. Requires network access to run `npx skills` and installs `SKILL.md` from GitHub `main` rather than the offline npm tarball.
- **Approach B: Remove `skill` and `install` commands completely.**
  - Smallest CLI surface, but drops the branded `npx testbotpro install` command and breaks anyone invoking it.
- **Approach C: Deprecate custom installer in place first.**
  - Zero immediate breakage, but keeps 9 files, 9 test files, and `prompts` around for another release cycle.

**Why Approach A:** Preserves the branded `npx testbotpro install` UX, feeds the `skills.sh` leaderboard, fixes read-only VM installs by default, and still gives users `testbotpro -g install` when they want a global CLI binary.

## Decided Behavior

### 1. Command and Flag Mapping (`src/skill/shim.ts`, `src/cli.ts`)

- Root `program` defines `.option('-g, --global', 'install globally (for install: also runs npm install -g testbotpro)')` so `testbotpro -g install` and `testbotpro -g skill` parse cleanly.
- `install` and `skill` also accept `-g, --global`, `-a, --agent <name>` (repeatable), `-y, --yes`, and pass-through extra args (`allowUnknownOption(true)` or trailing args) forwarded to `npx -y skills`.
- Effective `global = Boolean(opts.global || program.opts().global)`.
- `buildSkillsArgs(action, opts)` constructs the `npx` argument list:
  - `install` / `add`: `['-y', 'skills', 'add', 'timothyjordan/testbotpro', '--skill', 'testbotpro', ...(global ? ['-g'] : []), ...agentFlags, ...(yes ? ['-y'] : []), ...extraArgs]`
  - `remove` / `uninstall`: `['-y', 'skills', 'remove', 'testbotpro', ...(global ? ['-g'] : []), ...agentFlags, ...(yes ? ['-y'] : []), ...extraArgs]`
  - `check`: `['-y', 'skills', 'check', ...extraArgs]`
  - `update`: `['-y', 'skills', 'update', ...extraArgs]`
  - `list`: `['-y', 'skills', 'list', ...(global ? ['-g'] : []), ...agentFlags, ...extraArgs]`
- For `testbotpro install` when `global` is true:
  1. Spawn `npm install -g testbotpro` (inheriting stdio). If it exits non-zero, propagate the failure and do not run `npx skills`.
  2. Spawn `npx` with `buildSkillsArgs('install', opts)` (inheriting stdio) and propagate its exit code.
- For `testbotpro install` when `global` is false, and for all `testbotpro skill [action]` calls:
  - Spawn `npx` with `buildSkillsArgs(action, opts)` directly (no `npm install -g`) and propagate its exit code.

### 2. Cleanup and Dependencies

- Remove `src/skill/{registry,detect,plan,run,install,prompt,source,fsFacade}.ts` and `test/skill.{registry,detect,plan,run,install,integration,source,fakeFs}.test.ts`.
- Keep `src/skill/frontmatter.ts` (and `test/skill.frontmatter.test.ts`) for `test/version.test.ts`, or inline the minimal frontmatter check if cleaner.
- Remove `prompts` and `@types/prompts` from `package.json` and run `pnpm install` to update `pnpm-lock.yaml`.

### 3. Docs and Site Updates

- Update `README.md`, `site/index.html`, `site/getting-started.html`, `site/how-it-works.html`, and `harness/antigravity/README.md` to document:
  - `npx testbotpro install` (or `npx skills add timothyjordan/testbotpro --skill testbotpro`) for project install,
  - `npx testbotpro -g install` for global CLI + global skill install,
  - `npx testbotpro skill [add|remove|check|update|list]` delegating to `npx skills`.
- Run `pnpm site:agents` to regenerate `site/*.md`, `site/llms.txt`, and `site/sitemap.md`.
- Remove `.agents/references/skill-installer.md` (and its bullet in `AGENTS.md` Context map), since `AGENT_REGISTRY` no longer exists.

## Left to the Builder

- Exact command-runner injection interface in `src/skill/shim.ts` for unit testing and `PATH`-stubbed CLI E2E testing in `test/harness.e2e.test.ts`.
- Exact error message text for unknown `testbotpro skill <action>` values.
