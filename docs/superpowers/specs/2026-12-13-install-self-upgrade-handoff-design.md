# Prevent Self-Upgrade Crash on Global Install and Pin `@latest` in Install Docs

**Issue:** TJ-2320
**Date:** 2026-12-13

## Problem

When a user already has an older global `testbotpro` installation (such as `0.7.0`) and runs `npx testbotpro install`, `npx` resolves the already-installed global binary on `PATH` instead of fetching the latest version from npm.

In `0.7.0`, `testbotpro install` unconditionally ran `npm install -g testbotpro` first, which overwrote the running process's own global `node_modules/testbotpro` directory in-place with `0.9.0`. Because `0.9.0` migrated skill installation to `npx skills` and removed the `prompts` dependency (along with `dist/skill/prompt.js`), the still-running `0.7.0` process immediately failed on its lazy `import('prompts')` with:

```text
Cannot find package 'prompts' imported from .../node_modules/testbotpro/dist/skill/prompt.js
```

Even in `0.9.0` and `main`, [`runInstallShim`](../../../src/skill/shim.ts) with `global: true` (`testbotpro -g install` or `testbotpro install -g`) runs `npm install -g testbotpro` and then continues executing the old process's `SKILLS_PKG` pin and post-install guidance instead of delegating to the newly installed binary. If a future version changes post-install behavior or removes dependencies, the same class of stale-process failure can recur.

## Goals

1. Ensure global self-upgrades via `testbotpro -g install` / `testbotpro install -g` hand off the skill-installation step to the newly installed `testbotpro` binary instead of continuing in the stale parent process.
2. Fall back cleanly to `npx -y skills` if the newly installed `testbotpro` binary is not reachable on `PATH` (for example, a custom npm global prefix outside `PATH`).
3. Update user-facing install snippets in `README.md` and `site/` to use `npx testbotpro@latest install` (and `npx testbotpro@latest -g install`) so `npx` fetches the latest published CLI instead of silently reusing an outdated global install.

## Non-Goals

- Changing everyday non-install CLI snippets (`npx testbotpro plan`, `npx testbotpro judge`, `npx testbotpro skill check`, etc.) to `@latest`, which would add unnecessary registry lookups on every command.
- Rewriting the rendered OG card image (`site/assets/*.png`) or its alt text that describes the text inside the PNG.

## Design

### 1. Global install handoff in `src/skill/shim.ts`

Add a pure helper `buildGlobalHandoffArgs(opts: SkillShimOptions): string[]`:

```ts
export function buildGlobalHandoffArgs(opts: SkillShimOptions): string[] {
  const agentFlags = (opts.agent ?? []).flatMap((a) => ['-a', a]);
  const extra = opts.extraArgs ?? [];
  return [
    'skill',
    'install',
    '-g',
    ...agentFlags,
    ...(opts.yes ? ['-y'] : []),
    ...extra,
  ];
}
```

Update `runInstallShim(opts, deps)`:

- Validate `opts.extraArgs` upfront with `assertValidInstallArgs` before running any command.
- When `opts.global` is false or unset, preserve existing behavior: run `npx` with `buildSkillsArgs('install', opts)` and print `formatPostInstallPrompt()` on exit `0` unless `--json` is present.
- When `opts.global` is true:
  1. Log `Installing testbotpro globally (npm install -g testbotpro)...` and run `npm install -g testbotpro`.
  2. If `npm` returns a non-zero exit code, return that exit code immediately without installing the skill or printing the post-install prompt.
  3. Log `Installed testbotpro globally. Installing the agent skill...`.
  4. Spawn the newly installed CLI via `run(NAME, buildGlobalHandoffArgs(opts))` (`testbotpro skill install -g ...`).
     - Why `skill install -g` instead of `install -g`: `skill install -g` executes only the skill installer and post-install guidance without re-running `npm install -g`, preventing infinite recursion.
     - On a successful handoff (or any non-zero exit code from the child other than Windows command-not-found `9009`), return that exit code directly. Do **not** print `formatPostInstallPrompt()` in the parent process, because the child `testbotpro skill install` prints the new version's prompt itself (respecting `--json`).
     - If spawning `testbotpro` fails because the binary is not on `PATH` (a thrown error with `code === 'ENOENT'`, or exit code `9009` when `platform === 'win32'`), fall back to running `npx` with `buildSkillsArgs('install', opts)` and print `formatPostInstallPrompt()` on exit `0` when `shouldPrintPostInstallPrompt('install', opts)` is true.
     - Re-throw any spawn error other than `ENOENT` (such as `EACCES`).
- Accept an optional `platform?: NodeJS.Platform` field in `runInstallShim`'s `deps` parameter (defaulting to `process.platform`) so Windows `9009` fallback behavior can be verified deterministically on any OS.

### 2. Pin `@latest` in install documentation

Update install snippets in:

- `README.md` (`npx testbotpro install`, `npx testbotpro -g install`, `npx testbotpro install -g`)
- `harness/antigravity/README.md` (`npx testbotpro install`, `npx testbotpro -g install`)
- `site/index.html` (hero install box)
- `site/getting-started.html` (header install box, Step 1 install box, Step 3 CLI reference)
- `site/index.md` (`Install` section)
- `site/getting-started.md` (Step 1 and Step 3 sections)

Re-run `pnpm site:agents` and verify `pnpm site:agents:check` and `pnpm check:agent-readability` stay green.

## Acceptance Criteria

1. `buildGlobalHandoffArgs` always starts with `['skill', 'install', '-g']`, forwards repeatable `-a <agent>` flags in order, includes `-y` only when `yes` is true, appends `extraArgs` in order, and never mutates input arrays.
2. `runInstallShim({ global: true, ... })` runs `npm install -g testbotpro` first, aborts on non-zero exit without invoking `testbotpro` or `npx`, and on exit `0` invokes `testbotpro` with `buildGlobalHandoffArgs(opts)`.
3. When the `testbotpro` handoff succeeds (exit `0`), `runInstallShim` returns `0`, does not call `npx`, and does not print a duplicate `/testbotpro init` prompt from the parent process.
4. When the `testbotpro` handoff exits non-zero (other than `9009` on `win32`), `runInstallShim` returns that exit code directly without falling back to `npx` and without printing the post-install prompt.
5. When `testbotpro` is not found on `PATH` (`ENOENT` error on any platform, or exit code `9009` on `win32`), `runInstallShim` falls back to `npx` with `buildSkillsArgs('install', opts)` and prints the post-install prompt on exit `0` unless `--json` is set.
6. Non-`ENOENT` errors from invoking `testbotpro` propagate without falling back to `npx`.
7. Local installs (`global` false/omitted) remain unchanged: skip `npm` and `testbotpro`, invoke `npx` directly, and print the post-install prompt on exit `0` unless `--json` is set.
8. All user-facing install snippets in `README.md`, `harness/antigravity/README.md`, `site/index.html`, `site/getting-started.html`, `site/index.md`, and `site/getting-started.md` use `npx testbotpro@latest`.
9. `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`, `pnpm site:agents:check`, and `pnpm check:agent-readability` all pass.
