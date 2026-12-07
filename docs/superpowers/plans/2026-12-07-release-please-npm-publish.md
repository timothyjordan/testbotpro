# Automated npm Publishing Implementation Plan (TJ-1454)

Spec: [2026-12-07-release-please-npm-publish-design.md](../specs/2026-12-07-release-please-npm-publish-design.md)

## Tasks

### Task 1: Add release-please config and manifest + SKILL.md version markers
- Create `release-please-config.json` and `.release-please-manifest.json` (seeded at `0.7.0`).
- Add `# x-release-please-start-version` / `# x-release-please-end` markers in `SKILL.md` and `.agents/skills/testbotpro/SKILL.md`.
- Verify `test/version.test.ts` and `test/skill.frontmatter.test.ts` still pass.

### Task 2: Update `.github/workflows/publish.yml` and `.agents/references/releasing.md`
- Replace tag-triggered `publish.yml` with the two-job `release-please` + `publish` workflow (with `workflow_dispatch` escape hatch, OIDC Trusted Publishing, `npm install -g npm@latest`, and GA4 publish-time env injection).
- Update `.agents/references/releasing.md` to describe the automated release PR flow.

### Task 3: Verify
- Run `pnpm lint`, `pnpm typecheck`, `pnpm test:unit` (including `test/version.test.ts` and `test/skill.frontmatter.test.ts`).
- Commit atomically, push branch, and open PR referencing `TJ-1454`.
