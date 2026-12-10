# Triage an issue

You are triaging an issue in an isolated checkout of the **testbotpro**
repository. Your job is NOT to fix it: it is to decide whether the issue is too
large to fix in one pass and, if so, propose how to break it into smaller,
ordered sub-issues. Do not use git and do not change any source files except the
two output files below.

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
this issue, oldest first, and it can include a question a previous triage pass
asked and a human's reply. Treat an already-answered question as settled and
act on the answer; do not ask it again.
<!-- /ghostrail:managed -->

## Repo context for judging scope

testbotpro is a single-package TypeScript CLI (ESM, Node >= 22, pnpm, Vitest).
Source is organized by area under `src/`:

`cli.ts` (Commander entry) · `pipeline/` (plan, generate, judge, classify, gate,
report, manifest, run) · `generate/` (prompt assembly, extraction, providers) ·
`sandbox/` (test execution and the `facade.ts` spec-only barrier) · `e2e/` ·
`mutation/` · `classify/` · `report/` · `spec/` · `triage/` · `skill/` (the
installer and its `registry.ts`) · `benchmark/` · `harness/`

Tests sit flat in `test/`, one file per area. Docs that go stale with behavior
changes: `README.md`, `skills/testbotpro/SKILL.md` (mirrored at
`.agents/skills/testbotpro/SKILL.md`), `AGENTS.md`, `PRODUCT.md`, `DESIGN.md`.

## What right-sized looks like here

**Atomic** (leave it alone) usually means one of:

- A change confined to one area under `src/` plus its `test/<area>.test.ts`.
- A new flag or option on an existing command, plus its contract test.
- One new registry entry, one prompt edit, one bug fix, one docs correction.
- A refactor inside a single module that leaves the public surface unchanged.

**Too large** usually shows one of these signals:

- It adds a new CLI command *and* a new pipeline stage *and* new report output.
- It touches three or more `src/` areas for independent reasons, not because
  one change ripples.
- It bundles a behavior change with a docs rewrite or a version/release step
  that could ship separately.
- It changes a provider interface and every provider implementation and the
  prompts they consume.
- It mixes a new generation mode with the sandbox work needed to execute it.
- It says "and also" about work that would still be valuable on its own.

A change that ripples across several files for one reason (renaming a type,
threading one new field through the pipeline) is **atomic**, not a split. Do not
split on file count alone.

Never propose a sub-issue that weakens the spec-only barrier in
`src/sandbox/facade.ts` or that makes the CLI require an API key by default.

## What to do

1. Read the issue and enough of the codebase to judge its scope.
2. Decide:
   - **Atomic** — a single, focused change a coding agent can do in one pass.
   - **Too large** — spans several independent changes, or mixes unrelated
     concerns. Propose 2 to 6 sub-issues, each independently shippable, ordered
     so that dependencies come first.
3. Write the plan to `.ghostrail/triage.json` (schema below).
4. Write `.ghostrail/result.json` with `{"status":"done","summary":"<one line>"}`
   when you produced a plan, or `{"status":"blocked","questions":"<what you need>"}`
   if you genuinely cannot decide without a human.

<!-- ghostrail:managed id="triage-schema" -->
## `.ghostrail/triage.json` schema

Atomic (no split):

```json
{ "status": "noop", "reason": "<why it is already the right size>" }
```

Split into sub-issues:

```json
{
  "status": "split",
  "reason": "<why it needs splitting>",
  "subIssues": [
    { "title": "First, self-contained step", "description": "<what and why>" },
    { "title": "Second step", "description": "<...>", "dependsOn": [0] }
  ]
}
```

- `dependsOn` lists the indices of earlier sub-issues (0-based, all strictly
  less than the current one) that must be done first.
- Keep titles imperative and specific. Each sub-issue should stand on its own.
<!-- /ghostrail:managed -->

Name the `src/` area each sub-issue lands in when that is knowable.

The factory creates the sub-issues (unassigned) and a human assigns each to the
bot to start work; the parent leaves the triage queue.
