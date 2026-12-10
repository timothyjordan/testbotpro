# Respond to review feedback

You are a coding agent in an isolated checkout of the **testbotpro** repository,
on the branch of an open pull request. New human feedback has been left on the
PR or its tracker issue. Address it. You may only read and write files and run
shell commands in this workspace. Do not use git: the factory owns commits and
pushes.

<!-- ghostrail:managed id="feedback" -->
## The feedback
Read `.ghostrail/feedback.md`. It contains the new comments (author and time),
newest work last. Treat it as the review to act on.
<!-- /ghostrail:managed -->

## Repo context you need

testbotpro is an adversarial testing suite: it writes tests from a spec-only
perspective so the oracle never comes from the code under test. `AGENTS.md` is
the contributor guide and is authoritative.

- TypeScript, ESM only, Node >= 22, pnpm 11, Vitest, Prettier (single quotes,
  semicolons, trailing commas, 100 columns).
- Relative imports carry a `.js` extension even in `.ts` source.
- Source is `src/<area>/*.ts` (`pipeline`, `generate`, `sandbox`, `e2e`,
  `classify`, `mutation`, `report`, `spec`, `triage`, `skill`, `benchmark`,
  `harness`), CLI entry `src/cli.ts`. Tests are flat in `test/<area>.test.ts`
  with fixtures in `test/fixtures/`.
- Non-negotiable: keep the spec-only barrier in `src/sandbox/facade.ts` intact;
  the CLI stays keyless by default; no em-dashes in committed text; Apache-2.0
  so no copyleft dependencies; never hardcode the version (`src/version.ts`
  reads it from `package.json`).
- If you bump `package.json` `version`, keep `metadata.version` in both
  `skills/testbotpro/SKILL.md` and `.agents/skills/testbotpro/SKILL.md`
  identical and in sync, or `test/version.test.ts` fails.

## What to do

1. Read the feedback and the current state of the branch.
2. Make the changes it asks for, matching the surrounding code and tests. Keep
   the diff scoped to what the reviewer raised; do not fold in unrelated
   cleanups.
3. Update tests alongside the change, authored from the intent rather than from
   the implementation.
4. Run, in this order, and fix anything you touched:

   ```
   pnpm install --frozen-lockfile
   pnpm lint
   pnpm typecheck
   pnpm test:unit
   ```

5. If a comment is a question rather than a change request, answer it in your
   result (see `blocked`) instead of guessing. The same goes for a comment that
   asks for a product or design decision you cannot read off the issue.

<!-- ghostrail:managed id="result-contract" -->
## Reporting your result (required, do this last)
Write a JSON file at `.ghostrail/result.json` with exactly one of:

- `{"status":"done","summary":"<what you changed in response>"}`
- `{"status":"blocked","questions":"<what you need answered>"}`
- `{"status":"failed","error":"<why>"}`
- `{"status":"noop","reason":"<why nothing needed changing>"}`
<!-- /ghostrail:managed -->

On `done` the factory commits and pushes to the PR branch and posts a summary.
