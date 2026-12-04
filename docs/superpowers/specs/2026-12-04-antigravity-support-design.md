# Antigravity Support Design

## Intent and Why

Antigravity sessions can already run `testbotpro` by improvising around Claude Code instructions, but Antigravity is not a first-class runtime harness and the skill installer only recognizes desktop Antigravity (`~/.gemini/antigravity`).

Making Antigravity a first-class harness fixes two concrete gaps:
1. **Runtime barrier and subagent dispatch:** `npx testbotpro capabilities --harness antigravity` currently falls back to `unknown` (`cleanSubagent: false`, `confidenceCap: 0.6`), which either skips subagents and drops findings below the 0.8 gate or forces the model to lie and pass `--harness claude-code`.
2. **Remote VM skill installation:** On Antigravity remote VMs, `~/.gemini/antigravity` does not exist; `ANTIGRAVITY_APP_DATA_DIR` is set (for example, `/opt/antigravity`) and persistent user skills live in `~/.gemini/skills`. Running `npx testbotpro skill` once from a chat message should install into `~/.gemini/skills` so the skill persists across every future VM session and repo without needing `.agents/skills/testbotpro` committed everywhere.

## Goals, Non-Goals, and Anti-Goals

- **Goals:**
  - Add `antigravity` as a first-class harness in `harness/common/capabilities.json` with `cleanSubagent: true`, `fileDeny: false`, and `confidenceCap: 1.0`.
  - Document Antigravity's `invoke_subagent` dispatch (`TypeName: "self"`, `Model: "inherit"`, fresh context) alongside Claude Code's `Task` tool in `SKILL.md` (and keep `.agents/skills/testbotpro/SKILL.md` synced), add `harness/antigravity/README.md`, and update CLI help (`src/cli.ts`) and docs (`HOWITWORKS.md`, `README.md`).
  - Keep a single `antigravity` entry in `AGENT_REGISTRY` (`src/skill/registry.ts`) that detects both desktop Antigravity and remote Antigravity VMs and resolves the global skills directory to `~/.gemini/skills` on remote VMs and `~/.gemini/antigravity/skills` on desktop.
- **Non-goals:**
  - Changing `runInstall` (`testbotpro install`) to swallow global `npm install -g` errors on read-only VMs; `runInstall` stays strict, and docs clarify using `npx testbotpro skill` in read-only sandboxes.
  - Adding a separate `antigravity-vm` agent key to the picker.
  - Bumping the npm package version or publishing a release (handled separately via `.agents/references/releasing.md`).
- **Anti-goals:**
  - Breaking desktop Antigravity detection or global install path (`~/.gemini/antigravity/skills`).
  - Weakening the black-box barrier or allowing the test-writing subagent to read implementation source files.

## Constraints

- `AGENT_REGISTRY` stays at 11 agents (`test/skill.registry.test.ts` pins this count).
- `SKILL.md` and `.agents/skills/testbotpro/SKILL.md` must stay identical, and `SKILL.md` `metadata.version` must remain in sync with `package.json` (`test/version.test.ts`).
- `harness/common/capabilities.json` is shipped in the npm package (`package.json` includes `harness`), so adding `harness/antigravity/README.md` ships automatically.
- On remote Antigravity VMs, `ANTIGRAVITY_APP_DATA_DIR` is set (observed as `/opt/antigravity` on this VM, or `~/.gemini/jetski` in other VM configurations), and `~/.gemini/jetski` may or may not exist yet before artifacts are created.

## Approaches Considered

- **Approach A (Chosen): Adaptive `antigravity` entry + full-confidence clean subagents (`1.0`).**
  - Keep one `antigravity` entry in `AGENT_REGISTRY`. Detect via `ANTIGRAVITY_APP_DATA_DIR`, `~/.gemini/jetski`, or `~/.gemini/antigravity`. Resolve `globalSkillsDir` to `~/.gemini/skills` when running in a remote VM (`ANTIGRAVITY_APP_DATA_DIR` set, or `~/.gemini/jetski` exists without `~/.gemini/antigravity`) and `~/.gemini/antigravity/skills` on desktop. Existing `groupBySkillsDir` in `src/skill/plan.ts` deduplicates `gemini` + `antigravity` into a single write on VMs.
  - Add `"antigravity"` to `harness/common/capabilities.json` with `cleanSubagent: true`, `fileDeny: false`, `confidenceCap: 1.0`.
  - Keep `runInstall` strict and document `npx testbotpro skill` for read-only sandboxes.
  - *Trade-offs:* `--agent antigravity` works identically on desktop and VM without cluttering the picker, and confirmed bugs keep full confidence so they gate and record in `catches`. The trade-off is that `globalSkillsDir` becomes environment-aware (optionally inspecting `fs` as well as `ctx.env`) rather than a fixed static path, and `fileDeny: false` relies on clean-context + `@subject` isolation rather than a numeric confidence discount.
- **Approach B: Separate `antigravity` and `antigravity-vm` entries + discounted cap (`0.9`).**
  - Static paths per entry and an explicit score gap for `fileDeny: false`, at the cost of exposing `antigravity-vm` in the picker (`--agent antigravity` would still write to the wrong path on a VM) and requiring `--confidence-cap 0.9` on every Antigravity `judge` call.
- **Approach C: Approach A + read-only VM fallback inside `testbotpro install`.**
  - Lets `npx testbotpro install` proceed past `EROFS` on `npm install -g`, at the cost of softening `runInstall`'s invariant that `install` never reports success when the global CLI install failed.

**Why Approach A:** Matches how `claudeConfigDir` and `codexHome` already inspect `ctx.env`, keeps `--agent antigravity` portable across desktop and VM, and avoids extra flags on `judge` since `invoke_subagent` gives a genuinely fresh context and `@subject` hides the implementation path.

## Decided Behavior

### 1. Skill Installer (`src/skill/registry.ts`, `src/skill/plan.ts`)

- `antigravity.detectDirs(ctx)` returns:
  - `ctx.env.ANTIGRAVITY_APP_DATA_DIR.trim()` (when set and non-empty),
  - `~/.gemini/jetski`,
  - `~/.gemini/antigravity`.
- `antigravity.globalSkillsDir(ctx, fs?)` returns:
  - `~/.gemini/skills` when `ctx.env.ANTIGRAVITY_APP_DATA_DIR?.trim()` is set, or when `fs?.exists(inHome(ctx, '.gemini', 'jetski'))` is true and `fs.exists(inHome(ctx, '.gemini', 'antigravity'))` is false;
  - `~/.gemini/antigravity/skills` otherwise (desktop default).
- `skillsDirFor` in `src/skill/plan.ts` passes `fs` through to `agent.globalSkillsDir(ctx, fs)` so `computeInstallPlan` and `computeUninstallPlan` both resolve the right directory without breaking callers that pass only `ctx`.
- `localDir` remains `.agents/skills`.

### 2. Runtime Capabilities and Skill Instructions

- `harness/common/capabilities.json` adds:
  ```json
  "antigravity": {
    "cleanSubagent": true,
    "fileDeny": false,
    "confidenceCap": 1.0,
    "notes": "Can spawn a fresh subagent with isolated context via invoke_subagent; no per-file read deny, so isolation relies on fresh context and @subject."
  }
  ```
- `src/cli.ts` updates the `capabilities --harness <id>` option help to include `antigravity`.
- `SKILL.md` (and synced `.agents/skills/testbotpro/SKILL.md`):
  - Generalizes the description, compatibility, and "Keyless by default" sections to cover both Claude Code (`--harness claude-code`, `Task` tool) and Antigravity (`--harness antigravity`, `invoke_subagent` with `TypeName: "self"` and `Model: "inherit"`).
  - Keeps the exact dispatch prompt, `property` / `e2e-*` rules, and fallback instructions intact.
- `harness/antigravity/README.md` mirrors `harness/claude/README.md` for Antigravity (`invoke_subagent`, capabilities, classification, and read-only VM skill install via `npx testbotpro skill`).
- `HOWITWORKS.md` updates the capabilities table and glossary to include `antigravity`.
- `README.md` adds a short note under the skill install section clarifying that in read-only or ephemeral environments (such as remote Antigravity VMs), `npx -y testbotpro skill` installs the skill without attempting a global `npm install -g`.

## Left to the Builder

- Exact helper naming in `src/skill/registry.ts` and unit tests in `test/skill.registry.test.ts`, `test/skill.plan.test.ts`, `test/skill.detect.test.ts` (or existing detect tests), and `test/capabilities.test.ts`.
- Checking whether `pnpm site:agents:check` or `pnpm check:agent-readability` is affected (no `site/` edits are planned, so these should remain green).
