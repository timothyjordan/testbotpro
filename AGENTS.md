# AGENTS.md

## This project

`testbotpro`: TypeScript, Node 22+, Vitest, fast-check, and Playwright, plus a static marketing and documentation site under `site/`. Unit, property, and E2E pipeline tests live in `test/`. Site build and agent-readability scripts live in `scripts/site/` and `scripts/check-agent-readability.mjs`.

- Run CLI from source: `pnpm exec tsx src/cli.ts <command>` (or `node bin/testbotpro.mjs <command>`)
- Site checks (no standalone Playwright E2E suite for `site/`): `pnpm check:agent-readability` and `pnpm site:agents:check`
- Rebuild site agent-readable artifacts: `pnpm site:agents`

### Conventions

- The CLI is **keyless by default**: generation is delegated to clean subagents (see `skills/testbotpro/SKILL.md`). Only `generate` and `run --provider` use an API key.
- The test oracle must never come from the code under test. `src/sandbox/facade.ts` (the body-stripped facade) is the structural barrier; keep it intact.
- License is Apache-2.0; do not name, import, or suggest a copyleft-licensed tool.
- ESLint and Prettier ignore `.agents/`.

## Context map

- `.agents/references/releasing.md`: npm release process, version bump checklist, and `skills/testbotpro/SKILL.md` version sync.
- `.agents/skills/testbotpro/SKILL.md`: adversarial test-writing flow for unit, property, and E2E tests.

## Testing

- Use the `testbotpro` skill to author and update unit, property, and E2E tests (never hand-write tests against the implementation).
- Run it after implementing a plan or code change, deriving specs from the plan, task, PR, or docs rather than the code.
- Treat failing generated tests as candidate bugs to triage; never weaken assertions to make a suite pass.
- Commit generated tests (and remove obsolete ones) so they run in your normal test command.

<!-- reporig:start -->
<!-- Managed by /reporig (.agents/reporig.json). Edit outside this fence or run /reporig to reconfigure. -->

## Workflow rules

1. **Sync first:** Check `git status` and pull the latest default branch from origin before starting new work.

2. **Branching:** Create a focused feature branch from the default branch before editing code; never commit directly to `main`.

3. **Intent and planning:** Write and get user approval on a spec and implementation plan in `docs/superpowers/specs/` and `docs/superpowers/plans/` before non-trivial code changes.

4. **Verification oracle:** Verify against written specs as a black-box oracle rather than mirroring implementation details.

5. **Pre-commit checks:** Run `pnpm lint`, `pnpm typecheck`, `pnpm test:unit` and confirm green output before committing.

6. **Commit and push cadence:** Commit atomically after each completed plan task; push the feature branch once all planned tasks and local checks pass.

7. **PR and merge gate:** Push feature branch when automated checks pass, open a PR, monitor CI and roborev, fix any issues that come up, and provide verification and testing steps once CI and roborev are green. Never merge without explicit user approval. Confirm GitHub Actions checks pass.

8. **Issue tracking:** Track all work in Linear (project: `testbotpro`) through `Todo` -> `In Progress` -> `In Review` -> `Done`. Reference exact issue IDs in commits and PRs only when directly addressed.

## Autonomy boundaries

- **Always (autonomous):** Run local read-only repo inspection, linters, typechecks, and test suites.
- **Ask first (human gate):**
  1. Install new third-party dependencies.
  2. Edit applied database migrations or public API contracts.
  3. Modify CI/CD workflows or deployment configurations.
  4. Modify any sibling or external repository.
- **Never (hard stops):**
  1. Commit, print, or expose `.env` files, API keys, tokens, or secrets.
  2. Hand-edit lockfiles or generated directories instead of running the package manager or generator.
  3. Delete or weaken failing spec tests to force a green build without user triage.
  4. Commit directly to `main` or force-push shared branches.

## Tooling & references

- **SDLC providers:** Source: GitHub (`gh` CLI or GitHub MCP). Issues: Linear (project: `testbotpro`). CI: GitHub Actions.
- **Vendored skills:** Load repository skills from `.agents/skills/` (linked at `.claude/skills/`; run `/reporig` to reconfigure workflows or update vendored packs).
- **Workflow spine:** Follow `obra/superpowers` skills in `.agents/skills/` across discovery, planning, implementation, and review.
- **Craft and domain packs:** Apply `cloudflare/security-audit-skill`, `blader/humanizer`, `pbakaus/impeccable`, `emilkowalski/skills`, `addyosmani/web-quality-skills` (and 3 more in `.agents/reporig.json`) from `.agents/skills/`.
- **Linear CLI fallback:** Prefer the connected Linear MCP server; when unavailable in remote sessions, read and follow `.agents/references/linear-cli-shim.md` to bootstrap `.agents/references/linear-cli.mjs` (never hardcode keys).

## Writing style

- Use plain, direct English in specs, code comments, commit messages, PR descriptions, and documentation; avoid filler and buzzwords.
- Never use em dashes or spaced hyphens as sentence punctuation; use commas, colons, parentheses, or separate sentences instead.
<!-- reporig:end -->
