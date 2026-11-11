# AGENTS.md

Instructions for AI coding agents working in this repository. Human contributors are welcome to follow them too.

The workflow sections below are shared boilerplate across Timothy Jordan's repositories. The "This project" section is specific to this repo. If an `AGENTS.md` closer to the file you are editing disagrees with this one, the closer file wins. A direct instruction from the user in the conversation overrides both.

## This project

`testbotpro`: an adversarial testing suite that writes unit, property, and E2E tests from a spec-only, independent perspective so the test oracle never comes from the code under test. TypeScript, Node 22+, Vitest, fast-check, and Playwright, plus a static marketing and documentation site under `site/`. The package manager is pnpm.

| Task | Command |
|------|---------|
| Install | `pnpm install` |
| Type check | `pnpm typecheck` |
| Lint | `pnpm lint` |
| Unit and property tests (Vitest) | `pnpm test:unit` |
| Production build (`dist/`) | `pnpm build` |
| Run CLI from source | `pnpm exec tsx src/cli.ts <command>` (or `node bin/testbotpro.mjs <command>`) |
| Site agent-readability check | `pnpm check:agent-readability` |
| Rebuild site agent-readable artifacts | `pnpm site:agents` |

- Unit, property, and E2E pipeline tests live in `test/`.
- Static site pages and markdown sources live in `site/`, and site build/check scripts live in `scripts/site/` and `scripts/check-agent-readability.mjs`.
- Agent skills copied into the repo live in `.agents/skills/`: `testbotpro` (the test-writing flow below, synced from the root `SKILL.md`), `impeccable` (frontend design and UI review), and `a14y` (agent-readability auditing). `impeccable` and `a14y` are copies of upstream skills, so update them by copying a newer version over, not by editing them here. ESLint ignores `.agents/`.

### Releasing and publishing to npm

**ALWAYS bump the version before `npm publish`.** npm refuses to publish over an already-published version, so publishing without a bump fails with `You cannot publish over the previously published versions`.

Before publishing:

1. Bump `version` in `package.json` (semver: patch for fixes, minor for features).
2. Keep `metadata.version` in `SKILL.md` (and `.agents/skills/testbotpro/SKILL.md`) in sync with `package.json`.
3. `pnpm test:unit && pnpm typecheck && pnpm lint`.
4. Confirm `node bin/testbotpro.mjs --version` prints the new version.
5. `npm publish` (the `prepublishOnly` hook builds `dist`).

Prefer bumping the version **inside the same PR** as the feature or fix it ships, so `main` is always ahead of the published version and a publish just works. `main` and the published version should never sit at the same number with unreleased changes on `main`.

The `--version` string is read from `package.json` at runtime (`src/version.ts` via `createRequire`); never hardcode it. `test/version.test.ts` guards against drift.

### Adding a coding agent to the skill installer

`testbotpro skill` installs the agent skill for a fixed set of coding agents ("harnesses"), all defined in one place: `src/skill/registry.ts`, in the `AGENT_REGISTRY` array. Detection, the interactive picker, `--agent`, copy and symlink installs, and `uninstall` all iterate over that array, so adding one entry flows through every code path automatically.

1. Append an entry to `AGENT_REGISTRY` with `name` (the stable `--agent` key), `label`, `detectDirs` (absolute dirs whose existence means the agent is configured; reuse the `inHome` / `xdgConfigHome` / `claudeConfigDir` / `codexHome` helpers), `globalSkillsDir`, and `localDir` (the project-local path; use `.agents/skills` if the agent reads that shared convention so it dedupes with the other shared-dir agents).
2. Update the pinned registry length in `test/skill.registry.test.ts` (the "offers every supported harness" test), then run `pnpm test:unit`.

The skill content is the same `SKILL.md` for every agent; the installer ships the bundled `SKILL.md` (no network), so `package.json` `version` and `SKILL.md` `metadata.version` must stay in sync (guarded by `test/version.test.ts`).

### Conventions

- The CLI is **keyless by default**: generation is delegated to clean subagents (see `SKILL.md`). Only `generate` and `run --provider` use an API key.
- The test oracle must never come from the code under test. `src/sandbox/facade.ts` (the body-stripped facade) is the structural barrier; keep it intact.
- License is Apache-2.0; do not name, import, or suggest a copyleft-licensed tool.

## Workflow rules

1. **Start from an up-to-date repo.** Before beginning work, check that the local repo is current with its remote. If it isn't and there are no local changes, run `git fetch && git pull`. If there are local changes, ask the user first.
2. **Create a branch first.** Do not make code changes on the main branch. Before writing any code, create a branch with a meaningful name, such as `feature/add-search`, `fix/header-alignment`, or `refactor/api-utils`.
3. **Write unit tests with testbotpro.** In a JS/TS project, author or update unit and property tests for every code change using the testbotpro adversarial flow (see "Writing tests with testbotpro"). That way the test oracle comes from the spec, not the implementation. Delete obsolete tests when code is removed. In other languages, write unit tests the normal way.
4. **Write E2E tests with testbotpro.** For user-facing changes, generate E2E tests with testbotpro's `e2e-http` or `e2e-browser` modes, which emit Playwright specs. Structure and run them as described in "E2E testing with Playwright".
5. **Fix all lint and type errors.** Run the project's lint and type-check commands (see "This project", or find them in package scripts, a Makefile, or CI config). Fix any warnings or errors in code you touch. In statically typed languages, do not leave type errors.
6. **Run tests before committing.** Run the project's unit test command before every commit. Do not assume code works without verification.
7. **Commit after each task.** Make a local commit every time a task on the plan or todo list is completed.
8. **Push only when done.** Push to the remote only after all tasks are complete.
9. **Always open a PR and merge to main.** When changes are tested and ready, open a pull request and merge it to main. Do not leave branches unmerged. Get the user's confirmation before merging to main.
10. **Track work in Linear.** Create Linear issues for all work, at least one per commit, using whatever Linear access your harness provides (an MCP server or a CLI). Ask the user which Linear project the issues belong to. Assign each issue to the current user. For a plan, create all of its issues at the start of implementation with the status "Todo". Move each issue to "In Progress" while building it, to "In Review" until the user approves it, and then to "Done". Include the issue IDs in the relevant PRs.
11. **Have the user test locally before every PR.** After pushing a branch and before opening its PR, start a local dev environment and ask the user to test. Give step-by-step instructions for testing each change, and use the same steps in the PR description. Broad approvals such as "continue", "keep going", "merge and proceed", or "start the next one" do not waive this step. Each PR needs its own explicit OK, given after you have:
    - pushed the branch,
    - said how to test it locally, and
    - named any saved notes or memories that apply to this PR.

    Treat opening a PR (for example `gh pr create`) as a gated action. If you can't point to a message where the user approved this PR's local test plan, don't open it.
12. **Ask before touching other repositories.** If a task needs changes in a repository other than this one (branches, commits, pushes, PRs, or any remote change), ask the user for explicit permission first.
13. **Reference only the Linear issues a change addresses.** Mention a Linear ID in a commit or PR only if that commit or PR fixes or addresses it. Leave every other issue ID out.

## Writing tests with testbotpro

- **Author tests with testbotpro, not by hand.** In JS/TS projects, use the testbotpro adversarial suite to write unit, property, and E2E tests from the spec and intent, so the test oracle never comes from the code under test. Do not hand-write tests that assert whatever the implementation currently does.
- **One-time setup:** if `npx testbotpro` is unavailable, run `npx testbotpro install`. That installs the CLI globally along with the agent skill. Generation runs in clean subagents inside your agent harness, so no API key is needed.
- **For each change, run this flow:**
  1. Pick the changed units or exports, or the feature covered by the PR or issue.
  2. Write a `spec.md` for each unit from intent only: the task, plan, PR or issue, docstrings, declared types, and README. Never read the implementation body to write the oracle. `npx testbotpro spec --impl <file> --unit <name>` scaffolds a draft from the public contract. Keep the claims that match real intent.
  3. Run `npx testbotpro plan --targets <file> --modes adversarial,property`. Add `e2e-http` or `e2e-browser` for user-facing changes.
  4. Dispatch one clean subagent per request (`npx testbotpro requests`) to write the test files. Then run `npx testbotpro judge`, `classify --list`, and `report`.
  5. Treat a failing test as a candidate bug to triage, not noise to delete. Classify it as a spec violation, a spec ambiguity, or a wrong test.
  6. **Record every catch.** Whenever a testbotpro-generated test fails and exposes behavior the existing tests did not cover, add an entry to the central log at `~/.claude/testbotpro-wins.md`. If the file doesn't exist, create it with a `# testbotpro wins` heading. Log every such failure, whatever its final triage, because the failing case itself is the record of untested behavior. Don't log runs where nothing new failed.
- **Keep the barrier honest.** You have usually already seen or written the implementation, so the clean subagent is what keeps the tests independent. Check that `npx testbotpro capabilities --harness <id>` reports `cleanSubagent: true`. Supported ids are `claude-code`, `codex`, and `cursor`. If a clean subagent can't run, say so and treat the run as advisory. Never weaken an assertion to match what the code appears to do.
- **Commit the generated tests** and their specs with the code, and run them with the project's normal test command (rule 6). testbotpro emits standard Vitest and Playwright files, which live and run like any other test.
- **Log entry format (step 6).** Add each catch to `~/.claude/testbotpro-wins.md` using the block below, so entries stay consistent and searchable. Use the current date from your session, since no automation stamps it.

  ```markdown
  ### YYYY-MM-DD: <project name>
  - **Unit / file:** <path::export under test>
  - **What testbotpro caught:** <one line: the behavior that failed and why prior tests missed it>
  - **Triage:** spec-violation | spec-ambiguity | test-wrong
  - **Outcome:** <bug fixed / spec clarified / test corrected / open>
  - **Test file:** <path to the committed test, and Linear/PR ref if any>
  ```
- **Exceptions:** if a unit's intended behavior can't be recovered, ask the user for it first. Never invent an oracle just to satisfy this rule. Pure config and other non-code changes are out of scope.

## E2E testing with Playwright

- **Use Playwright (`@playwright/test`) for all E2E testing** of the web app. Tests live in the repo, usually in `e2e/` or `tests/e2e/`, and are committed with the code they cover.
- **Install Playwright in the project** if it isn't set up yet, using the project's package manager. With pnpm: `pnpm create playwright`, or `pnpm add -D @playwright/test && pnpm exec playwright install`. Do not install it globally.
- **Write and update specs with every user-facing change.** Add specs for new features, update them when behavior changes, and delete them when features are removed.
- **Run E2E tests before each commit and PR,** headless by default. Use the project's E2E script if there is one (`pnpm test:e2e` here). Otherwise use `pnpm exec playwright test` or your package manager's equivalent.
- **Prefer resilient locators.** Where practical, use role-based locators (`getByRole`, `getByLabel`, `getByText`) over CSS selectors.
- **For authenticated sessions,** log in once in a Playwright setup project and reuse the saved storage state across tests, rather than logging in for each test. Read these variables from `.env.local`:
  - `TEST_USER_EMAIL`: the test user's email
  - `TEST_USER_PASSWORD`: the test user's password

  If they are missing, ask the user to add them before running authenticated E2E tests.
- **Debug failures with traces and screenshots** (`--trace on-first-retry`) before changing app or test code.

## Writing style

These rules apply to all writing in this repo: docs, comments, commit messages, PR descriptions, issues, and site text.

- Use plain, straightforward English. Skip buzzwords.
- Never use em dashes. Don't use a spaced hyphen (` - ` or ` -- `) as a stand-in for one either. Rewrite the sentence with a comma, colon, period, or parentheses instead. Use hyphens only in compound words (`agent-readable`) and number ranges.
