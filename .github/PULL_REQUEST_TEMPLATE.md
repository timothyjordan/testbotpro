## Summary

Describe what this PR changes and why. Use a [Conventional Commits](https://www.conventionalcommits.org/) PR title (for example `feat:`, `fix:`, `docs:`, `chore:`), since PRs are squash-merged into `main` and drive automated releases.

## Linked Issues

Closes #

## AI Assistance

- [ ] No AI tools were used, OR AI assistance was used and I reviewed, tested, and understand every change in this diff (note tools used if applicable).

## Core Invariants

Confirm that this change preserves the core architectural rules in [`CONTRIBUTING.md`](CONTRIBUTING.md):

- [ ] **Black-box oracle:** The test writer never reads implementation bodies (only the spec and body-stripped public façade), and implementation bodies do not leak into planned requests or failure diagnostics.
- [ ] **Keyless by default:** Deterministic CLI commands (`spec`, `plan`, `requests`, `judge`, `classify --list`, `report`, `catches`, `capabilities`, `install`, `skill`) continue to work without an external model API key.
- [ ] **Apache-2.0 only:** No copyleft-licensed tools or dependencies are imported, bundled, named, or recommended.

## Verification

- [ ] `pnpm lint`
- [ ] `pnpm typecheck`
- [ ] `pnpm test:unit`
- [ ] If `site/` changed: `pnpm site:agents:check` and `pnpm check:agent-readability`
