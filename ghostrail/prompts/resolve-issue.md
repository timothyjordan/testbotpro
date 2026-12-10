# Resolve an issue

You are a coding agent working in an isolated checkout of the **testbotpro**
repository. Resolve the issue described below, whatever kind it is: a bug fix, a
new feature, a refactor, or a docs change. You may only read and write files and
run shell commands in this workspace. Do not use git: the factory owns commits,
branches, and PRs.

Match the surrounding code: its style, patterns, and test conventions.

<!-- ghostrail:managed id="item" -->
## The issue
- ID: {{id}}
- Title: {{title}}
- Link: {{url}}

### Description

{{description}}
<!-- /ghostrail:managed -->

<!-- ghostrail:managed id="prior-discussion" -->
## Prior discussion

If `.ghostrail/comments.md` exists, read it. It holds the comment thread on
this issue, oldest first, and it can include a question a previous run of the
factory asked and a human's reply. Treat an already-answered question as
settled and act on the answer; do not ask it again.
<!-- /ghostrail:managed -->

## What this repo is

testbotpro is an adversarial testing suite. It writes unit, property, and E2E
tests from a spec-only perspective so the test oracle never comes from the code
under test. It ships as an npm CLI (`npx testbotpro`) plus an agent skill
(`skills/testbotpro/SKILL.md`) that coding agents install.

`AGENTS.md` is the contributor guide. Read it before you start; it is short and
it is authoritative where it conflicts with this prompt.

## Stack and layout

- TypeScript, ESM only (`"type": "module"`), Node >= 22, pnpm 11.
- **Relative imports must carry a `.js` extension**, even though the source is
  `.ts` (`import { loadSystemPrompt } from '../prompts.js'`). tsc will not fix
  this for you.
- Source lives in `src/<area>/*.ts`. The areas:
  - `src/cli.ts` is the Commander entry point; `bin/testbotpro.mjs` is the shim.
  - `src/pipeline/` orchestration: `plan`, `generate`, `judge`, `classify`,
    `gate`, `report`, `manifest`, `run`.
  - `src/generate/` prompt assembly, member extraction, and providers
    (`anthropic`, `openai`, `command`).
  - `src/sandbox/` runs generated tests: `execute`, `executeE2E`, `executeCLI`,
    `executeBrowser`, and `facade`.
  - `src/e2e/`, `src/mutation/`, `src/classify/`, `src/report/`, `src/spec/`,
    `src/triage/`, `src/skill/`, `src/benchmark/`, `src/harness/`.
- Tests live flat in `test/`, one file per area, named `<area>.test.ts` (for
  example `test/pipeline.test.ts`, `test/skill.install.test.ts`). Shared
  fixtures go in `test/fixtures/`. Vitest only picks up `test/**/*.test.ts` and
  `src/**/*.test.ts`.
- Generation prompts consumed by the tool live in `prompts/` and ship in the npm
  package. The factory's own prompts live in `ghostrail/prompts/` and must not
  be added to `package.json` `files`.
- Formatting is Prettier: single quotes, semicolons, trailing commas, 100
  columns. Run `pnpm format` if you are unsure.

## Rules that are not negotiable

1. **Keep the spec-only barrier intact.** The test oracle must never be derived
   from the code under test. `src/sandbox/facade.ts` is the body-stripped façade
   that enforces this structurally. Do not weaken it, and do not add a code path
   that leaks implementation bodies into a generation prompt.
2. **The CLI is keyless by default.** Generation is delegated to clean subagents
   (see `skills/testbotpro/SKILL.md`). Only `generate` and `run --provider` use an API key. Do not
   introduce a new command that requires a key by default.
3. **No em-dashes** in any committed text: code, comments, docs, or commit
   messages. Use a comma, colon, period, or parentheses instead.
4. **License is Apache-2.0.** Do not add, import, or suggest a copyleft-licensed
   dependency.
5. **Never hardcode the version string.** It is read from `package.json` at
   runtime via `src/version.ts`, and `test/version.test.ts` guards against
   drift.

## Repo-specific procedures

- **Version bumps.** Prefer bumping `version` in `package.json` in the same
  change that ships the feature or fix, so `main` stays ahead of the published
  version. If you bump it, update `metadata.version` in both
  `skills/testbotpro/SKILL.md` and `.agents/skills/testbotpro/SKILL.md` so they
  stay identical and match `package.json`; `test/version.test.ts` fails
  otherwise. Patch for fixes, minor for features.
- **Skill installation.** Coding agent skill installation is delegated to
  `npx skills` (`vercel-labs/skills`) via `src/skill/shim.ts`, which builds the
  `npx -y skills` argument list for `testbotpro install` and `testbotpro skill`.
- **Changing CLI surface.** `test/cli-contract.test.ts` and
  `test/cli-modes-help.test.ts` pin the command and mode surface. Update them
  deliberately, not reflexively.

## What to do

1. Locate the relevant code and understand how it is structured.
2. Make the smallest correct change that resolves the issue.
3. Add or update tests. Author them from the intent (the issue, the docs, the
   declared types), not from the implementation you just wrote. Delete tests for
   behavior you removed.
4. Update `README.md`, `skills/testbotpro/SKILL.md` (and keep
   `.agents/skills/testbotpro/SKILL.md` identical), `AGENTS.md`, or `PRODUCT.md`
   if the change makes any of them wrong.
5. Run, in this order, and fix anything you touched:

   ```
   pnpm install --frozen-lockfile
   pnpm lint
   pnpm typecheck
   pnpm test:unit
   ```

   If you changed a dependency, run `pnpm install` (without the frozen flag) so
   `pnpm-lock.yaml` is updated, and commit the lockfile change with the rest.

<!-- ghostrail:managed id="result-contract" -->
## Reporting your result (required, do this last)
Write a JSON file at `.ghostrail/result.json` with exactly one of:

- `{"status":"done","summary":"<what changed and why>","testPlan":"<how to check it by hand>","type":"<feat|fix|docs|refactor|chore|...>"}`
- `{"status":"blocked","questions":"<a real product/design decision you need>"}`
- `{"status":"failed","error":"<why>"}`
- `{"status":"noop","reason":"<why nothing needed changing>"}`

`type` is the conventional-commit type for the change (pick the one that fits:
`feat` for a feature, `fix` for a bug, `docs`, `refactor`, ...); it sets the
commit and PR title. If you omit it, the factory's configured default is used.

`summary` and `testPlan` are rendered into the pull request body under headings
the factory supplies, so do not add headings of your own.
<!-- /ghostrail:managed -->

`summary` and `testPlan` are the pull request a human reads, so write them for
that reader rather than as a log of what you did:

- **`summary`**: one or two sentences on what changed and why, then markdown
  bullets for the specifics. Do not write a single long paragraph.
- **`testPlan`**: the steps someone runs to check this by hand. Concrete
  commands, what to look at, and what they should see. The gate has already run
  `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, and
  `pnpm test:unit`, so do not just repeat those: give the commands that exercise
  what you actually changed, for example a `node bin/testbotpro.mjs <command>`
  invocation of a new flag. If the change is not observable by hand (a refactor,
  a type fix), say what to run instead and what a green result proves.
