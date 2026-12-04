# Releasing and publishing to npm

**ALWAYS bump the version before `npm publish`.** npm refuses to publish over an already-published version, so publishing without a bump fails with `You cannot publish over the previously published versions`.

Before publishing:

1. Bump `version` in `package.json` (semver: patch for fixes, minor for features).
2. Keep `metadata.version` in `SKILL.md` (and `.agents/skills/testbotpro/SKILL.md`) in sync with `package.json`.
3. `pnpm test:unit && pnpm typecheck && pnpm lint`.
4. Confirm `node bin/testbotpro.mjs --version` prints the new version.
5. `npm publish` (the `prepublishOnly` hook builds `dist`).

Prefer bumping the version **inside the same PR** as the feature or fix it ships, so `main` is always ahead of the published version and a publish just works. `main` and the published version should never sit at the same number with unreleased changes on `main`.

The `--version` string is read from `package.json` at runtime (`src/version.ts` via `createRequire`); never hardcode it. `test/version.test.ts` guards against drift.
