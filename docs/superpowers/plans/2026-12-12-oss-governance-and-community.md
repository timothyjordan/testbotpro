# Open Source Governance, Security Settings, and Contributor Onboarding Plan

**Linear issue:** `TJ-2309`
**Spec:** [`docs/superpowers/specs/2026-12-12-oss-governance-and-community-design.md`](../specs/2026-12-12-oss-governance-and-community-design.md)
**Branch:** `chore/oss-governance-and-community`

## Tasks

### Task 1: Commit design spec and implementation plan
- Save spec and plan under `docs/superpowers/`.
- Commit atomically.

### Task 2: Apply GitHub security and repository settings (Phase 1)
- Enable Dependabot vulnerability alerts and automated security fixes via `gh api`.
- Enable `secret_scanning` and `secret_scanning_push_protection` via `gh api`.
- Enable GitHub Discussions, `delete_branch_on_merge`, and squash-only PR merges on both the repository settings and the `Protect main` ruleset.
- Delete `ghostrail` label and create `language-adapter`, `security`, and `triage` labels.
- Verify resulting GitHub API state.

### Task 3: Add governance, support, ownership, and notice files (Phase 2)
- Create `GOVERNANCE.md`, `SUPPORT.md`, `.github/CODEOWNERS`, and `NOTICE`.
- Update `package.json` `files` array to include `NOTICE`.
- Update `.github/ISSUE_TEMPLATE/config.yml` to link GitHub Discussions and `SUPPORT.md`.
- Run local checks and commit atomically.

### Task 4: Update contributor docs, PR template, security policy, and README (Phase 3)
- Update `CONTRIBUTING.md` with Conventional Commits, Apache-2.0 Section 5 inbound licensing, AI-assisted contribution guidelines, and GitHub-vs-Linear issue guidance.
- Update `.github/PULL_REQUEST_TEMPLATE.md` with Conventional Commit title and AI disclosure items.
- Update `SECURITY.md` Supported Versions table to be version-agnostic across `0.x` releases.
- Update `README.md` with Community & Governance links.
- Run local checks and commit atomically.

### Task 5: Add Dependabot config, CI site check, tests, and onboarding issues (Phase 4)
- Create `.github/dependabot.yml` for weekly grouped `npm` and `github-actions` updates.
- Add `pnpm run site:agents:check` to `.github/workflows/agent-readability.yml`.
- Add `test/oss-community.test.ts` validating OSS community files, `package.json` `NOTICE` packaging, `SECURITY.md` version resilience, `.github/dependabot.yml`, and CI enforcement.
- Run `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`, `pnpm site:agents:check`, and `pnpm check:agent-readability`.
- Commit atomically.
- Seed 3 public GitHub onboarding issues (`language-adapter` Python, `language-adapter` Go, and a `good first issue` non-TS E2E example).

### Task 6: Push branch, open PR, update Linear, and verify CI
- Push `chore/oss-governance-and-community` to `origin`.
- Open a pull request referencing `TJ-2309` with verification steps.
- Move `TJ-2309` to `In Review` in Linear and link the PR.
- Monitor GitHub Actions checks until green and report back for merge approval.
