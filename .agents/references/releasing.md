# Releasing and publishing to npm

Releases are automated by `release-please` and npm Trusted Publishing (OIDC) in `.github/workflows/publish.yml`. No `NPM_TOKEN` secret is stored in the repository.

## Routine release flow

1. Merge PRs to `main` using Conventional Commits (`feat:` for minor bumps, `fix:` for patch bumps). Do not manually bump `package.json` or `CHANGELOG.md` in feature PRs.
2. On push to `main`, `release-please` opens or updates a Release PR that bumps:
   - `package.json` (`version`)
   - `CHANGELOG.md`
   - `skills/testbotpro/SKILL.md` (`metadata.version`, via `# x-release-please-start-version` markers)
   - `.agents/skills/testbotpro/SKILL.md` (`metadata.version`)
3. Review the Release PR. Note that when `release-please` runs with the default `GITHUB_TOKEN`, GitHub does not automatically trigger `ci.yml` on the Release PR (add a `RELEASE_PLEASE_TOKEN` repository secret if branch protection requires PR checks on Release PRs). Regardless, the `publish` job runs `pnpm lint`, `pnpm typecheck`, and `pnpm test:unit` (including `test/version.test.ts`) before publishing.
4. Merge the Release PR. `release-please` tags `v<version>` and creates a GitHub Release, then the `publish` job runs tests, upgrades `npm`, and runs `npm publish --provenance --access public` (which runs `prepublishOnly` to build `dist/`).

## Escape hatch (republish after infra failure)

If `release-please` tagged a release (for example `v0.8.0`) but the npm publish step failed due to a transient outage, trigger the `publish` workflow manually via `workflow_dispatch` in GitHub Actions and pass `tag: v0.8.0`. The workflow checks out `refs/tags/<tag>`, verifies `package.json` matches the tag, runs all checks, and publishes that exact tagged commit.

## Runtime version source

The `--version` string is read from `package.json` at runtime (`src/version.ts` via `createRequire`); never hardcode it. `test/version.test.ts` guards against drift.
