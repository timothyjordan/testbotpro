# Automated npm Publishing via release-please (TJ-1454)

## Problem

`.github/workflows/publish.yml` currently triggers only on pushed `v*` tags. Cutting a release still requires a human to manually bump `package.json`, `SKILL.md`, `.agents/skills/testbotpro/SKILL.md`, and `CHANGELOG.md`, then tag and push.

## Design

Adopt the `timothyjordan/a14y` `release-please` + npm Trusted Publishing (OIDC) pattern, simplified for this single-package `pnpm` repo, while keeping the workflow filename `.github/workflows/publish.yml` so existing npmjs.com Trusted Publisher settings require no reconfiguration.

### 1. Root configuration files
- `release-please-config.json`:
  - `release-type`: `"node"`
  - `include-v-in-tag`: `true`
  - `bump-minor-pre-major`: `true` (so `feat:` commits on `0.x.y` bump minor, e.g. `0.7.0` -> `0.8.0`, and `fix:` commits bump patch)
  - `packages["."]`: `extra-files` of type `"generic"` targeting both `SKILL.md` and `.agents/skills/testbotpro/SKILL.md` so `metadata.version` stays in sync with `package.json` automatically (required by `test/version.test.ts`).
- `.release-please-manifest.json`:
  - `{ ".": "0.7.0" }` seeded to the last tagged release (`v0.7.0`).

### 2. Skill frontmatter version markers
Wrap `version: "0.7.0"` in both `SKILL.md` and `.agents/skills/testbotpro/SKILL.md` with YAML comment markers:
```yaml
metadata:
  # x-release-please-start-version
  version: "0.7.0"
  # x-release-please-end
```
Using adjacent comment lines (instead of an inline comment) keeps `parseSkillFrontmatter` in `src/skill/frontmatter.ts` untouched and valid.

### 3. Workflow (`.github/workflows/publish.yml`)
- Triggers on `push` to `main` and `workflow_dispatch` (manual republish escape hatch after an infra failure).
- Permissions: `contents: write`, `pull-requests: write`, `id-token: write`.
- Concurrency group `release-${{ github.ref }}` with `cancel-in-progress: false`.
- Job `release-please` (runs on `push` only): `googleapis/release-please-action@v5` with `config-file: release-please-config.json` and `manifest-file: .release-please-manifest.json`.
- Job `publish` (runs on `workflow_dispatch` OR when `release-please` succeeds with `releases_created == 'true'`):
  - Checks out `main`, sets up `pnpm` (`pnpm/action-setup@v4`) and Node 22 with `registry-url: 'https://registry.npmjs.org'`.
  - Runs `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`.
  - Upgrades npm (`npm install -g npm@latest`) so npm >= 11.5.1 performs OIDC Trusted Publishing auth.
  - Runs `npm publish --provenance --access public` with `GA4_MEASUREMENT_ID` and `GA4_MP_API_SECRET` from repository secrets (no `NPM_TOKEN`).

### 4. Documentation
Update `.agents/references/releasing.md` to document the `release-please` flow and `workflow_dispatch` escape hatch.
