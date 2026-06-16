# AGENTS.md

Guidance for AI agents and contributors working in this repo.

## Commands

- Install: `pnpm install`
- Typecheck: `pnpm typecheck`
- Lint: `pnpm lint`
- Unit tests: `pnpm test:unit`
- Build `dist/`: `pnpm build`
- Run the CLI from source: `pnpm exec tsx src/cli.ts <command>` (or `node bin/testbotpro.mjs <command>`)

Run typecheck, lint, and unit tests before every commit.

## Releasing / publishing to npm

**ALWAYS bump the version before `npm publish`.** npm refuses to publish over an
already-published version, so publishing without a bump fails with
`You cannot publish over the previously published versions`.

Before publishing:

1. Bump `version` in `package.json` (semver: patch for fixes, minor for features).
2. Keep `metadata.version` in `SKILL.md` in sync with `package.json`.
3. `pnpm test:unit && pnpm typecheck && pnpm lint`.
4. Confirm `node bin/testbotpro.mjs --version` prints the new version.
5. `npm publish` (the `prepublishOnly` hook builds `dist`).

Prefer bumping the version **inside the same PR** as the feature or fix it ships, so `main`
is always ahead of the published version and a publish just works. `main` and the published
version should never sit at the same number with unreleased changes on `main`.

The `--version` string is read from `package.json` at runtime (`src/version.ts` via
`createRequire`); never hardcode it. `test/version.test.ts` guards against drift.

## Adding a coding agent to the skill installer

`testbotpro skill` installs the agent skill for a fixed set of coding agents
("harnesses"), all defined in one place: `src/skill/registry.ts`, in the
`AGENT_REGISTRY` array. Detection, the interactive picker, `--agent`, copy and
symlink installs, and `uninstall` all iterate over that array, so adding one
entry flows through every code path automatically.

1. Append an entry to `AGENT_REGISTRY` with `name` (the stable `--agent` key),
   `label`, `detectDirs` (absolute dirs whose existence means the agent is
   configured; reuse the `inHome` / `xdgConfigHome` / `claudeConfigDir` /
   `codexHome` helpers), `globalSkillsDir`, and `localDir` (the project-local
   path; use `.agents/skills` if the agent reads that shared convention so it
   dedupes with the other shared-dir agents).
2. Update the pinned registry length in `test/skill.registry.test.ts` (the
   "offers every supported harness" test), then run `pnpm test:unit`.

The skill content is the same `SKILL.md` for every agent; the installer ships the
bundled `SKILL.md` (no network), so `package.json` `version` and `SKILL.md`
`metadata.version` must stay in sync (guarded by `test/version.test.ts`).

## Conventions

- The CLI is **keyless by default**: generation is delegated to clean subagents (see `SKILL.md`).
  Only `generate` / `run --provider` use an API key.
- The test oracle must never come from the code under test. `src/sandbox/facade.ts` (the
  body-stripped façade) is the structural barrier; keep it intact.
- **No em-dashes** in any committed text.
- License is Apache-2.0; do not name, import, or suggest a copyleft-licensed tool.
