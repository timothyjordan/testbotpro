---
title: Getting started · testbotpro
description: Install testbotpro and run the adversarial pass, in a coding agent with no key or in CI. How it activates, agent rules and hooks, the CLI reference, and how the pieces fit together.
updated: 2026-12-11
---

# Getting started

Install the agent skill (pass `-g` to also install the CLI globally), then let your coding
agent run the spec-only adversarial pass with no API key, or run it headless in CI.

## Quickstart

Requires Node >= 22. Most people run testbotpro through their coding agent (Claude Code,
Cursor, Codex, Antigravity, Copilot, and more): the model you already pay for writes the
tests, so there is **no key and no account**.

### 1. Install the skill

One command adds the `testbotpro` skill via `npx skills` across Claude Code, Antigravity,
Cursor, Codex, GitHub Copilot, Gemini CLI, and more (pass `-g` to install globally):

```bash
npx testbotpro@latest install
```

### 2. Wire it into AGENTS.md or CLAUDE.md

Right after install, run `/testbotpro init` in your coding agent (or ask `"run testbotpro init"`
in agents without slash commands). Your agent inspects your existing `AGENTS.md` / `CLAUDE.md`,
recommends repo vs. global placement and where to merge the rules, and optionally sets up the
post-change stop hook:

```text
/testbotpro init
```

Prefer to add the rule manually? Copy these four lines into `AGENTS.md` or `CLAUDE.md` (see
How it activates below for manual hook setup):

```markdown
## Testing
- Use the `testbotpro` skill to author and update unit, property, and E2E tests (never hand-write tests against the implementation).
- Run it after implementing a plan or code change, deriving specs from the plan, task, PR, or docs rather than the code.
- Treat failing generated tests as candidate bugs to triage; never weaken assertions to make a suite pass.
- Commit generated tests (and remove obsolete ones) so they run in your normal test command.
```

You can also trigger it on demand in chat by asking your agent to "use testbotpro to
adversarially test the functions I changed in this branch."

### 3. Approve the spec, then let the clean subagent run

Your agent drafts a `spec.md` from your plan, task, PR or issue, declared types, and
docstrings (never the implementation body) and shows it to you first. Confirm that the
rules you care about sit under `## Should` or `## Acceptance criteria`. From there, the
skill drives the CLI behind the scenes: it validates the spec and plans black-box requests,
spawns a **clean subagent** that cannot see the implementation to write the tests, and runs
them against your real code.

### 4. Triage findings and commit the tests

Reproduced bugs land in `.testbotpro/work/findings.{md,json,sarif}` ranked by confidence.
The generated tests are ordinary Vitest and Playwright files: commit them and they run in
your normal test command, whether or not testbotpro is installed. See CLI reference and
CI below if you prefer to drive the commands manually or run headless in CI.

## What it works on

| surface | languages | what it needs |
|---|---|---|
| `adversarial`, `property` | TypeScript or JavaScript | An exported function. A JSDoc-typed `.js` file works as well as a `.ts` one; an untyped file still works, with a thinner signature, so the spec carries more of the oracle. |
| `e2e-http` | Any language | A start command you supply. The app prints `TESTBOTPRO_PORT=<n>` when it listens, serves a health route, and serves a reset route that re-seeds state between runs. |
| `e2e-cli` | Any language | A binary to run. The contract is written from `--help` and your README. |
| `e2e-browser` | Any backend | Same start command, `TESTBOTPRO_PORT=<n>`, health route, and reset route as `e2e-http`, plus `@playwright/test` and an installed Chromium browser. |

Running the generated tests needs Node 22 or newer, whatever the subject is written in (your app itself does not need to use Node).

## Agent flow vs. CI flow

The oracle comes from the spec, never from the code under test. A **clean subagent** is the
structural barrier that keeps the pass honest: it writes tests from the public signatures,
types, and the spec, and never sees the implementation body. For the full mechanism,
including which layers of that barrier are enforced and which are honest gaps, read
https://testbotpro.dev/how-it-works

**In a coding agent (no key):**

1. **Your rules and hooks** nudge the agent to run the pass.
2. The **coding agent** (any supported agent: Claude Code, Antigravity, Cursor, Codex, Copilot, and more) invokes the **testbotpro skill**.
3. The skill drives the **CLI** (`plan`) to validate your spec and build black-box requests.
4. A **clean subagent** fills each request, writing tests without reading the code.
5. The CLI (`judge`) runs the tests against the real code, reproduces, and triages.
6. You get **findings**: reproduced spec-violations, ranked by confidence.

**In CI (headless, one key):** there is no agent to author the tests, so a provider fills
and classifies them. `testbotpro run` executes `plan -> generate -> judge -> classify -> report`
in one shot, and the build blocks only on reproduced, high-confidence spec-violations, so a
red build means a real, reproduced disagreement with your spec.

## How it activates

Two layers matter here, and only one is decided by the agent:

- **Authoring** the tests (`plan` -> clean subagent -> `judge`) is the part an agent chooses
  to do. A skill description, an agent rules file, or a hook can drive that choice.
- **Running** the generated tests is already deterministic: testbotpro emits standard Vitest
  and Playwright files, so once committed they run in `pnpm test` and CI like any other test.

To make the authoring pass reliable instead of best-effort, layer on as much as you want:

### 1. Agent rules

Run `/testbotpro init` in your coding agent to inspect your rules files and add these
automatically, or drop them into your agent's rules file (`AGENTS.md`, `CLAUDE.md`, `.cursorrules`,
or the equivalent) manually:

```markdown
## Testing
- Use the `testbotpro` skill to author and update unit, property, and E2E tests (never hand-write tests against the implementation).
- Run it after implementing a plan or code change, deriving specs from the plan, task, PR, or docs rather than the code.
- Treat failing generated tests as candidate bugs to triage; never weaken assertions to make a suite pass.
- Commit generated tests (and remove obsolete ones) so they run in your normal test command.
```

### 2. Opt-in post-change hook

For a deterministic nudge after every change, wire the bundled script into a generic Git
hook (works with any agent or editor) or your coding agent's lifecycle hook.

**Generic (Git: `.git/hooks/pre-commit`, Husky, or lefthook):**

```bash
# For pre-push, set TESTBOTPRO_BASE_REF=origin/main
node node_modules/testbotpro/harness/claude/hooks/stop-testbotpro.mjs --plain
```

**Claude Code (`.claude/settings.json`):**

```json
{
  "hooks": {
    "Stop": [
      { "hooks": [ { "type": "command",
        "command": "node node_modules/testbotpro/harness/claude/hooks/stop-testbotpro.mjs" } ] }
    ]
  }
}
```

**Antigravity (`.agents/hooks.json`):**

```json
{
  "testbotpro": {
    "Stop": [
      {
        "type": "command",
        "command": "node ../node_modules/testbotpro/harness/claude/hooks/stop-testbotpro.mjs --format antigravity"
      }
    ]
  }
}
```

**Cursor (`.cursor/hooks.json`):**

```json
{
  "version": 1,
  "hooks": {
    "stop": [
      { "command": "node node_modules/testbotpro/harness/claude/hooks/stop-testbotpro.mjs --format cursor" }
    ]
  }
}
```

### 3. Install the skill everywhere

Powered by `npx skills` across Claude Code, Antigravity, Cursor, Codex, GitHub Copilot,
Gemini CLI, Windsurf, and more:

```bash
npx testbotpro@latest install      # install the skill via npx skills
npx testbotpro@latest -g install   # global CLI (npm i -g) + global skill
npx testbotpro skill check         # check for skill updates
```

## CI

In CI there is no agent, so a provider fills and classifies the tests (the one place a key
is needed). Run `testbotpro run` or the composite GitHub Action; the build blocks only on
reproduced, high-confidence spec-violations.

```bash
testbotpro run --targets testbotpro.targets.json --provider anthropic --gate-confidence 0.8
```

The provider works with any model: `anthropic`, an OpenAI-compatible endpoint (`openai`), or a
shell-out to any model CLI (`command`). The key lives only here.

## CLI reference

| command | needs a key | what it does |
|---|---|---|
| `spec` | no | Scaffold a DRAFT `spec.md` from a unit's public signature and JSDoc. The implementation body is never read. |
| `plan` | no | Build spec + façade generation requests. `--modes adversarial,property,e2e-http,e2e-browser,e2e-cli`. |
| `requests` | no | List planned generation requests for an agent/subagent to fill. |
| `generate` | providers only | Fill the planned tests with a model provider. |
| `judge` | no | Run the tests against the implementation, triage, emit findings. |
| `classify` | no with `--list` | List classification requests, or run a provider classifier. |
| `report` | no | Merge verdicts, recompose confidence, rewrite the reports. |
| `catches` | no | Print the persistent catch log: gate-worthy bugs found across every past run, the ones your regular suite never ran. |
| `run` | yes | `plan -> generate -> judge -> classify -> report` in one shot, for CI/headless. |
| `benchmark` | yes | Adversarial-vs-baseline benchmark and leaderboard. `--mutation`, `--engine`, `--max-mutants`, `--classify`, `--gate-confidence`. |
| `capabilities` | no | Print harness capabilities used to choose the generation path. |
| `install` | no | Install the agent skill via `npx skills add`. Pass `-g` to also run `npm install -g testbotpro` and install the skill globally. |
| `skill` | no | Manage the agent skill via `npx skills` (`add`, `remove`, `check`, `update`, `list`). Forwards `-g`, `-a <agent>`, `-y`, and extra flags. |

Apache-2.0, free with no key for the local flow. Source and full docs:
https://github.com/timothyjordan/testbotpro
