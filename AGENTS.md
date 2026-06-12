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

## Conventions

- The CLI is **keyless by default**: generation is delegated to clean subagents (see `SKILL.md`).
  Only `generate` / `run --provider` use an API key.
- The test oracle must never come from the code under test. `src/sandbox/facade.ts` (the
  body-stripped façade) is the structural barrier; keep it intact.
- **No em-dashes** in any committed text.
- License is Apache-2.0; do not name, import, or suggest a copyleft-licensed tool.
