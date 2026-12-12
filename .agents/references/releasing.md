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

If `release-please` tagged a release (standard `v<version>`, for example `v0.8.0`) but the npm publish step failed due to a transient outage, trigger the `publish` workflow manually via `workflow_dispatch` in GitHub Actions and pass `tag: v0.8.0` (legacy component-prefixed `testbotpro-v<version>` tags are also accepted on manual dispatch). The workflow checks out `refs/tags/<tag>`, verifies `package.json` matches the tag, runs all checks, and publishes that exact tagged commit.

## Runtime version source

The `--version` string is read from `package.json` at runtime (`src/version.ts` via `createRequire`); never hardcode it. `test/version.test.ts` guards against drift.

## Analytics destination (maintainers)

Open-source clone-and-builds ship inert because no GA4 destination is configured in the repository. Official npm publishes bake in the GA4 destination at publish time from GitHub Actions secrets (and honor the opt-out flags and `CI`). Secrets are never committed: they live only in GitHub Actions secrets and a local, gitignored `.env.local`.

- **CLI (GA4 Measurement Protocol):** the GA4 measurement id and Measurement Protocol API secret are baked into `dist/` at publish time by `scripts/inject-telemetry-config.mjs`, which reads `GA4_MEASUREMENT_ID` and `GA4_MP_API_SECRET` from the environment. Set them once as repo secrets so the publish workflow can bake them:

  ```bash
  gh secret set GA4_MEASUREMENT_ID   # value: G-1234567890
  gh secret set GA4_MP_API_SECRET    # GA4 -> Admin -> Data streams -> Measurement Protocol API secrets
  ```

  To exercise it locally, put the same two keys in `.env.local` at the repo root; the injector reads it (real env vars win). When both are absent, the generated config is null and the CLI stays inert.
- **Website (GA4):** set `PUBLIC_GA_ID` as a Cloudflare Workers Builds environment variable and set the build command to `node scripts/site/inject-analytics.mjs`. It generates `site/analytics.js` and injects a deferred same-origin script tag at deploy time only, so the committed source stays clean and agent-readable.
