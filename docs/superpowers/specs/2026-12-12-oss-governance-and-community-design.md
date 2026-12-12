# Open Source Governance, Security Settings, and Contributor Onboarding Design

## Intent and Why

`testbotpro` is now public on GitHub and published on npm (`0.9.0`). Basic community files (`LICENSE`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `CONTRIBUTING.md`, issue forms, and a PR template) are in place, giving a 100% GitHub community health score. However, an audit of the repository and GitHub settings shows four concrete gaps for a public open source project:

1. **GitHub security and repository settings:** Dependabot vulnerability alerts, Dependabot security updates, secret scanning, and secret scanning push protection are disabled. GitHub Discussions is disabled, `delete_branch_on_merge` is off, all three PR merge strategies are enabled despite `release-please` relying on Conventional Commits, and an internal `ghostrail` label remains visible.
2. **Governance, support, and ownership:** There is no `GOVERNANCE.md` explaining how decisions are made or how contributors become maintainers, no `SUPPORT.md` routing usage questions away from bug reports, no `.github/CODEOWNERS`, and no root Apache-2.0 `NOTICE` file.
3. **Contributor workflow clarity:** [`CONTRIBUTING.md`](../../../CONTRIBUTING.md) omits Conventional Commits (needed by `release-please`), inbound Apache-2.0 licensing (Section 5 of `LICENSE`), AI-assisted PR expectations, and the distinction between public GitHub Issues and internal maintainer Linear tracking. [`SECURITY.md`](../../../SECURITY.md) hardcodes `0.9.x` in its Supported Versions table so it will go stale on the next minor bump. [`README.md`](../../../README.md) does not link directly to the community and policy files for npm readers.
4. **Automated hygiene and onboarding:** There is no `.github/dependabot.yml` to keep dependencies and SHA-pinned GitHub Actions current, CI does not enforce `pnpm site:agents:check`, and the public issue tracker has no `good first issue` / `help wanted` entry points.

## Goals and Non-Goals

**Goals:**
- Enable free GitHub security protections (Dependabot alerts/updates, secret scanning, push protection), Discussions, auto-delete branches, squash-only merges (matching `release-please`), and clean public labels.
- Add right-sized `0.x` governance (`GOVERNANCE.md` using a single-maintainer BDFL model with a documented path to co-maintainership and area/adapter ownership), `SUPPORT.md`, `.github/CODEOWNERS`, and a root `NOTICE` file included in the npm package.
- Update `CONTRIBUTING.md`, `.github/PULL_REQUEST_TEMPLATE.md`, `SECURITY.md`, `.github/ISSUE_TEMPLATE/config.yml`, and `README.md` so contributor expectations, licensing, AI usage, security versions, and community links are clear and version-resilient.
- Add `.github/dependabot.yml`, enforce `pnpm site:agents:check` in `.github/workflows/agent-readability.yml`, add unit tests validating the community/governance/dependabot/workflow invariants, and seed initial `help wanted` / `good first issue` GitHub issues.

**Non-Goals:**
- Forming a multi-company steering committee, foundation charter, or CLA bot (unnecessary for `0.x`; Apache-2.0 Section 5 covers inbound contributions).
- Implementing new language adapters or changing CLI runtime behavior.
- Adding `.github/FUNDING.yml` or paid-tier GitHub Advanced Security features.

## Concrete Design

### Phase 1: GitHub Repository Security and Settings
Applied via GitHub REST API (`gh api` / `gh repo edit` / `gh label`):
- Enable vulnerability alerts (`PUT /repos/timothyjordan/testbotpro/vulnerability-alerts`).
- Enable automated security fixes (`PUT /repos/timothyjordan/testbotpro/automated-security-fixes`).
- Enable `secret_scanning` and `secret_scanning_push_protection` via `PATCH /repos/timothyjordan/testbotpro` (`security_and_analysis`).
- Set `has_discussions: true`, `delete_branch_on_merge: true`, `allow_squash_merge: true`, `allow_merge_commit: false`, `allow_rebase_merge: false`, and update the `Protect main` ruleset `allowed_merge_methods` to `["squash"]` so ruleset and repo settings agree.
- Delete the internal `ghostrail` label and create `language-adapter`, `security`, and `triage` labels.

### Phase 2: Governance, Support, Ownership, and Attribution Files
- `GOVERNANCE.md`: Single-maintainer (BDFL) model for `0.x` (`@timothyjordan`), explicit roles (Users, Contributors, Area/Adapter Maintainers, Maintainers), change workflow (small fixes via PR; larger features, breaking changes, or new adapters via Issue/Discussion proposal first), path to maintainership, Code of Conduct enforcement reference, and succession/archival commitment.
- `SUPPORT.md`: Clear routing table (docs at `testbotpro.dev`, GitHub Discussions for Q&A/ideas, GitHub Issues for bugs/adapters, `SECURITY.md` for vulnerabilities) and best-effort solo-maintainer expectations. Linked from `.github/ISSUE_TEMPLATE/config.yml` alongside Discussions.
- `.github/CODEOWNERS`: Default `* @timothyjordan` with commented examples for future adapter/site co-maintainers.
- `NOTICE`: Standard Apache-2.0 notice attributing `testbotpro` and referencing `.agents/skills/THIRD_PARTY_NOTICES.md` for internal vendored agent skills; added to `package.json` `files`.

### Phase 3: Contributor Experience and Policy Sync
- `CONTRIBUTING.md`: Add sections for:
  - Issue tracking (GitHub Issues and Discussions for external contributors; note that Linear references in `AGENTS.md` are internal maintainer tracking only).
  - Commit and PR title conventions (Conventional Commits driving `release-please`, squash merge into `main`).
  - Licensing (Apache-2.0 inbound=outbound under Section 5 of `LICENSE`, no CLA required).
  - AI-assisted contributions (welcome when disclosed, human-reviewed line by line, locally verified, and compliant with the black-box oracle barrier).
- `.github/PULL_REQUEST_TEMPLATE.md`: Add Conventional Commit PR title reminder and AI-assistance disclosure checkbox/note.
- `SECURITY.md`: Replace hardcoded `0.9.x` / `< 0.9.0` with version-agnostic wording ("Latest `0.x` minor release" / "Older `0.x` releases") so it stays accurate across minor bumps.
- `README.md`: Add a concise Community & Governance section linking `GOVERNANCE.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `SUPPORT.md`, and `CHANGELOG.md`.

### Phase 4: Automated Hygiene and Onboarding
- `.github/dependabot.yml`: Weekly grouped updates for `npm` (dev and runtime minor/patch groups) and `github-actions`, using Conventional Commit prefixes (`chore(deps)` / `chore(ci)`).
- `.github/workflows/agent-readability.yml`: Add `pnpm run site:agents:check` before `pnpm run check:agent-readability` so site agent-readable artifacts stay verified in CI.
- `test/oss-community.test.ts`: Verify presence and key invariants of `GOVERNANCE.md`, `SUPPORT.md`, `NOTICE`, `.github/CODEOWNERS`, `.github/dependabot.yml`, `package.json` `files` including `NOTICE`, version-agnostic `SECURITY.md`, and `site:agents:check` in CI.
- Seed 3 public GitHub onboarding issues (`help wanted`, `language-adapter`, `good first issue` where appropriate):
  1. Python `LanguageAdapter` implementation (`help wanted`, `language-adapter`, `enhancement`).
  2. Go `LanguageAdapter` implementation (`help wanted`, `language-adapter`, `enhancement`).
  3. Add a focused `good first issue` documentation/example improvement (e.g., E2E target example for a Python or Go HTTP service) with clear acceptance criteria.

## Verification
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test:unit` (including new `test/oss-community.test.ts` and existing `test/workflows-security.test.ts`, `test/version.test.ts`, `test/release-config.test.ts`)
- `pnpm site:agents:check` and `pnpm check:agent-readability`
- Verify GitHub API state (`security_and_analysis`, `vulnerability-alerts`, `has_discussions`, `delete_branch_on_merge`, merge methods, labels, and seeded issues).
