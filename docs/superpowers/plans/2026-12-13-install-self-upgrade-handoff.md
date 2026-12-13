# Implementation Plan: Global Install Self-Upgrade Handoff and `@latest` Docs (TJ-2320)

**Spec:** `docs/superpowers/specs/2026-12-13-install-self-upgrade-handoff-design.md`
**Branch:** `fix/install-self-upgrade-handoff`

## Tasks

### Task 1: Implement global install handoff with PATH fallback in `src/skill/shim.ts`
- Add and export `buildGlobalHandoffArgs(opts: SkillShimOptions): string[]`.
- Update `runInstallShim` in `src/skill/shim.ts` so `opts.global === true` runs `npm install -g testbotpro` and then hands off to `testbotpro skill install -g ...` via `run(NAME, buildGlobalHandoffArgs(opts))`.
- Fall back to `npx` with `buildSkillsArgs('install', opts)` (plus post-install prompt on exit `0` when not `--json`) only when `testbotpro` is not found (`ENOENT` error or exit code `9009` when `platform === 'win32'`).
- Avoid printing a duplicate post-install prompt in the parent when the handoff child runs.
- Re-throw non-`ENOENT` errors.
- Run `pnpm typecheck && pnpm lint` and commit atomically.

### Task 2: Pin `@latest` in install snippets across `README.md` and `site/`
- Update `npx testbotpro install`, `npx testbotpro -g install`, and `npx testbotpro install -g` snippets to `npx testbotpro@latest ...` in:
  - `README.md`
  - `site/index.html`
  - `site/getting-started.html`
  - `site/index.md`
  - `site/getting-started.md`
- Run `pnpm site:agents`, `pnpm site:agents:check`, and `pnpm check:agent-readability`.
- Commit atomically.

### Task 3: Update unit/E2E tests and run adversarial verification with `testbotpro`
- Run `testbotpro` keyless workflow (`plan` -> clean subagent -> `judge` -> `report`) against the spec for `buildGlobalHandoffArgs` and `runInstallShim` to verify black-box edge cases and fix any real issues found.
- Update `test/skill.shim.test.ts` and `test/harness.e2e.test.ts` to cover:
  - `buildGlobalHandoffArgs` flag forwarding and immutability.
  - `runInstallShim` global handoff to `testbotpro skill install -g ...`, no duplicate prompt, non-zero exit propagation.
  - `ENOENT` and `win32` `9009` fallback to `npx`, and non-`ENOENT` error propagation.
  - CLI E2E test with stubbed `testbotpro` on `PATH` (handoff path) and without `testbotpro` on `PATH` (fallback path).
- Run `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`, `pnpm site:agents:check`, and `pnpm check:agent-readability`.
- Commit atomically, push `fix/install-self-upgrade-handoff`, open PR referencing `TJ-2320`, move `TJ-2320` to `In Review`, and verify CI + roborev.
