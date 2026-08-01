---
title: Getting started · testbotpro
description: Install testbotpro and run the adversarial pass, in a coding agent with no key or in CI. How it activates, agent rules and hooks, the CLI reference, and how the pieces fit together.
updated: 2026-08-01
---

# Getting started

testbotpro is an adversarial testing agent. It runs a separate, spec-only pass that writes
unit, property, and E2E tests from the intended contract, never the implementation, so the
oracle can't inherit the bug your coding agent just shipped.

## Quickstart

Requires Node >= 22. One command installs the CLI and the agent skill:

```bash
npx testbotpro install
```

Then just ask your coding agent to test something ("adversarially test this", "find the
bugs my tests miss"), or drive the CLI yourself. Inside a coding agent the model you already
pay for writes the tests, so there is **no key and no account**:

```bash
# 1. Plan: build a spec + black-box requests (no key)
testbotpro plan --unit clamp --impl src/clamp.ts --spec specs/clamp.md --modes adversarial,property
# 2. Generate: the agent dispatches one clean subagent per request
testbotpro requests
# 3. Judge: run the tests against the real code, triage, report (no key)
testbotpro judge
# 4. Classify + report: the agent fills verdicts, confidence composes
testbotpro classify --list
testbotpro report
```

Findings land in `.testbotpro/work/findings.{md,json,sarif}`.

## How it works

The oracle comes from the spec, never from the code under test. A **clean subagent** is the
structural barrier that keeps the pass honest: it writes tests from the public signatures,
types, and a normalized spec, and never sees the implementation body.

**In a coding agent (no key):**

1. **Your rules and hooks** nudge the agent to run the pass.
2. The **coding agent** (Claude Code, Cursor, Copilot, ...) invokes the **testbotpro skill**.
3. The skill drives the **CLI** (`plan`) to build a spec and black-box requests.
4. A **clean subagent** fills each request, writing tests without reading the code.
5. The CLI (`judge`) runs the tests against the real code, reproduces, and triages.
6. You get **findings**: reproduced spec-violations, ranked by confidence.

**In CI (headless, one key):** there is no agent to author the tests, so a provider fills
them. `testbotpro run` does plan then generate then judge in one shot, and the build blocks
only on reproduced, high-confidence spec-violations, so the gate does not cry wolf.

## How it activates

Installing the skill does not start a daemon. Two layers matter, and only one is decided by
the agent:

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

The skill installs into Claude Code, Cursor, GitHub Copilot, Gemini CLI, Codex, Windsurf,
Antigravity, Cline, OpenCode, Roo Code, and Zed. It needs no network (it copies the bundled
`SKILL.md`), and is idempotent:

```bash
npx -y testbotpro skill            # interactive picker
npx -y testbotpro skill --project  # install into the current repo for collaborators
npx -y testbotpro skill --check    # report whether your copy is out of date
```

## CI

In CI a provider fills the tests (the one place a key is needed). Run `testbotpro run` or the
composite GitHub Action; the build blocks only on reproduced, high-confidence spec-violations.

```bash
testbotpro run --targets testbotpro.targets.json --provider anthropic --gate-confidence 0.8
```

The provider is model-agnostic: `anthropic`, an OpenAI-compatible endpoint (`openai`), or a
shell-out to any model CLI (`command`). The key lives only here.

## CLI reference

| command | needs a key | what it does |
|---|---|---|
| `plan` | no | Build spec + façade generation requests. `--modes adversarial,property,e2e-http,e2e-browser,e2e-cli`. |
| `requests` | no | List planned generation requests for an agent/subagent to fill. |
| `generate` | providers only | Fill the planned tests with a model provider. |
| `judge` | no | Run the tests against the implementation, triage, emit findings. |
| `classify` | no with `--list` | List classification requests, or run a provider classifier. |
| `report` | no | Merge verdicts, recompose confidence, rewrite the reports. |
| `run` | yes | `plan -> generate -> judge` in one shot, for CI/headless. |
| `benchmark` | yes | Adversarial-vs-baseline benchmark and leaderboard. `--mutation`, `--engine`. |
| `capabilities` | no | Print harness capabilities used to choose the generation path. |
| `install` | no | Install the CLI globally and the agent skill, in one step. |
| `skill` | no | Install, update, or uninstall the agent skill (idempotent). |

Apache-2.0, free with no key for the local flow. Source and full docs:
https://github.com/timothyjordan/testbotpro
