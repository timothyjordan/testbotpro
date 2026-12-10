---
title: Getting started · testbotpro
description: Install testbotpro and run the adversarial pass, in a coding agent with no key or in CI. How it activates, agent rules and hooks, the CLI reference, and how the pieces fit together.
updated: 2026-12-10
---

# Getting started

Install the agent skill (pass `-g` to also install the CLI globally), then let your coding
agent run the spec-only adversarial pass with no API key, or run it headless in CI.

## Quickstart

Requires Node >= 22. One command installs the agent skill via `npx skills` (pass `-g` to also install the CLI globally):

```bash
npx testbotpro install
```

Then ask your coding agent to test something ("adversarially test this", "find the
bugs my tests miss"), or drive the CLI yourself. Inside a coding agent the model you already
pay for writes the tests, so there is **no key and no account**.

### Start with the spec, because the spec is the oracle

Write one `spec.md` per unit from intent: the task, the plan you already worked out with
your agent, the PR or issue, docstrings, declared types, the README. Never from the
implementation body. Your agent can do this for you, and should show you the result before
going further.

```bash
# optional: scaffold a draft from the public signature (no key)
npx testbotpro spec --impl src/clamp.ts --unit clamp --out specs/clamp.md
```

The draft proposes only what the signature and the docstring reveal, and it files everything
under the weakest headings. **Promote** the claims that matter to `## Should` or
`## Acceptance criteria`, since only those carry enough authority to fail a build, and add
the acceptance criteria from your plan or issue.

### Then run the pass

```bash
# 1. Plan: validate the spec and build black-box requests (no key)
npx testbotpro plan --unit clamp --impl src/clamp.ts --spec specs/clamp.md --modes adversarial,property
# 2. Generate: the agent dispatches one clean subagent per request
npx testbotpro requests
# 3. Judge: run the tests against the real code, triage, report (no key)
npx testbotpro judge
# 4. Classify + report: the agent fills verdicts, confidence composes
npx testbotpro classify --list
npx testbotpro report
```

Findings land in `.testbotpro/work/findings.{md,json,sarif}`. What lands in your repo is
ordinary Vitest and Playwright files: commit them and they run in your normal test command,
whether or not testbotpro is installed.

## What it works on

| surface | languages | what it needs |
|---|---|---|
| `adversarial`, `property` | TypeScript or JavaScript | An exported function. A JSDoc-typed `.js` file works as well as a `.ts` one; an untyped file still works, with a thinner signature, so the spec carries more of the oracle. |
| `e2e-http` | Any language | A start command you supply. The app prints `TESTBOTPRO_PORT=<n>` when it listens, serves a health route, and serves a reset route that re-seeds state between runs. |
| `e2e-cli` | Any language | A binary to run. The contract is written from `--help` and your README. |
| `e2e-browser` | Any backend | Same start command, `TESTBOTPRO_PORT=<n>`, health route, and reset route as `e2e-http`, plus `@playwright/test` and an installed Chromium browser. |

Running the generated tests needs Node 22 or newer, whatever the subject is written in (your app itself does not need to use Node).

### Two starting paths

**Path 1: TypeScript / JavaScript project (unit + property + E2E)**

```bash
npx testbotpro plan --unit clamp --impl src/clamp.ts --spec specs/clamp.md --modes adversarial,property
# Generate tests via your coding agent's clean subagent (no API key)
npx testbotpro judge
```

**Path 2: Any other language (Python, Go, Rust, Ruby) for E2E**

```bash
# Copy examples/targets.e2e-http.example.json or examples/targets.e2e-cli.example.json
# and point "start" / "bin" at your app (for example ["python3", "server.py"])
npx testbotpro plan --targets targets.json --modes e2e-http
# Generate tests via your coding agent's clean subagent (no API key)
npx testbotpro judge
```

## How it works

The oracle comes from the spec, never from the code under test. A **clean subagent** is the
structural barrier that keeps the pass honest: it writes tests from the public signatures,
types, and the spec, and never sees the implementation body. For the full mechanism,
including which layers of that barrier are enforced and which are honest gaps, read
https://testbotpro.dev/how-it-works

**In a coding agent (no key):**

1. **Your rules and hooks** nudge the agent to run the pass.
2. The **coding agent** (Claude Code, Cursor, Copilot, ...) invokes the **testbotpro skill**.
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

Drop these into your agent's rules file (`CLAUDE.md`, `AGENTS.md`, `.cursorrules`, ...):

```markdown
## Testing rules
- Author and update tests with testbotpro, never by hand. Derive the oracle from the
  spec/intent (task, plan, PR/issue, docstrings, types, README), never the implementation.
- Per change: pick the changed units, write a spec.md per unit from intent, then run
  testbotpro plan -> requests -> judge -> classify -> report. One clean subagent per request.
- Treat a failing generated test as a candidate bug to triage, not noise to delete.
- Run the generated Vitest/Playwright files with your normal test command before every commit.
```

### 2. Opt-in Stop hook

For a deterministic nudge after every change, wire the bundled Stop hook into Claude Code's
`settings.json`. It detects changed source files and reminds the agent to run the pass:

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

### 3. Install the skill everywhere

Powered by `npx skills` across Claude Code, Antigravity, Cursor, Codex, GitHub Copilot,
Gemini CLI, Windsurf, and more:

```bash
npx testbotpro install             # install the skill via npx skills
npx testbotpro -g install          # global CLI (npm i -g) + global skill
npx testbotpro skill check         # check for skill updates
```

## CI

In CI a provider fills the tests (the one place a key is needed). Run `testbotpro run` or the
composite GitHub Action; the build blocks only on reproduced, high-confidence spec-violations.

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
| `benchmark` | yes | Adversarial-vs-baseline benchmark and leaderboard. `--mutation`, `--engine`. |
| `capabilities` | no | Print harness capabilities used to choose the generation path. |
| `install` | no | Install the agent skill via `npx skills add`. Pass `-g` to also run `npm install -g testbotpro` and install the skill globally. |
| `skill` | no | Manage the agent skill via `npx skills` (`add`, `remove`, `check`, `update`, `list`). Forwards `-g`, `-a <agent>`, `-y`, and extra flags. |

Apache-2.0, free with no key for the local flow. Source and full docs:
https://github.com/timothyjordan/testbotpro
