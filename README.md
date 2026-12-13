<p align="center">
  <img src="https://testbotpro.dev/assets/banner.svg" alt="Test Bot Pro: adversarial testing agent" width="600">
</p>

<p align="center">
  <strong>adversarial testing agent</strong><br>
  <a href="https://testbotpro.dev">website</a> ·
  <a href="https://www.npmjs.com/package/testbotpro">npm</a> ·
  <a href="https://testbotpro.dev/how-it-works">how it works</a> ·
  Apache-2.0 · Node ≥ 22 · <em>alpha</em>
</p>

# testbotpro (alpha)

**An adversarial testing agent.** A separate pass, optionally on a separate model, that writes
unit and E2E tests from a genuinely *independent perspective*, deliberately probing both what your
code **should** do and what it **should not** do. It exists to catch the bugs nobody thought of
during planning, the ones a same-agent "write code, write tests that pass" loop bakes in instead of
catching.

> **Status:** the unit path, property mode, the staged triage classifier, the E2E adversaries (HTTP,
> Playwright, and CLI), and the mutation-scored benchmark with published pinned-model leaderboard
> numbers are all shipped and verified.

## Why this is different

Ask an agent to test the code it just wrote and the cheapest path is to run the function, look at
what comes out, and assert that. The test passes, and it proves nothing. It recorded the current
behavior, bugs included, and now guards them. Most LLM test generators work this way: they write
tests against the implementation and **keep only the tests that pass**. A [2024 study](https://arxiv.org/abs/2412.14137) found such
filtered tools caught **0% of injected bugs** while validating 60 to 68% of them into the suite as
"correct."

testbotpro turns the source of truth around. **The oracle comes from the spec, never from the code
under test.** The test writer sees the public signatures, the types, and your spec. It never sees an
implementation body, so a failing test means the code and your stated intent disagree. That failure
is the signal you came for.

The separation is built mechanically, not promised. The TypeScript compiler strips every function
body before the request is assembled, your implementation path is kept out of what the test writer
receives, and a test that asserts values your spec never mentions is flagged and loses confidence.

For the full mechanism, read [**HOWITWORKS.md**](https://github.com/timothyjordan/testbotpro/blob/main/HOWITWORKS.md): how the barrier is built, which of
its layers are enforced and which are honest gaps, and how a finding earns the right to fail a
build.

## What it works on

- **Unit and property tests: TypeScript or JavaScript.** A JSDoc-typed `.js` file works as well as a
  `.ts` one. An untyped file still works, with a thinner signature, so the spec carries more of the
  oracle.
- **E2E tests: any language.** For `e2e-http`, `e2e-cli`, and `e2e-browser`, your app is started by a
  command you supply and driven over HTTP, the command line, or a browser, so a Python, Go, or Ruby
  service qualifies. An `e2e-http` or `e2e-browser` target prints `TESTBOTPRO_PORT=<n>` when it
  listens and serves a health route plus a reset route (`e2e-browser` also uses `@playwright/test`
  and an installed Chromium browser).
- **Running the generated tests: Node 22 or newer**, whatever the subject is written in. testbotpro
  emits standard Vitest and Playwright files, so they run in your normal test command.

For non-TypeScript projects, copy
[`examples/targets.e2e-http.example.json`](https://github.com/timothyjordan/testbotpro/blob/main/examples/targets.e2e-http.example.json) or
[`examples/targets.e2e-cli.example.json`](https://github.com/timothyjordan/testbotpro/blob/main/examples/targets.e2e-cli.example.json) to `targets.json`,
write the spec file it references, point `start` (or `bin`) and `appDir` at your app, then run:

```bash
npx testbotpro plan --targets targets.json --modes e2e-http   # or --modes e2e-cli
# Fill tests with your coding agent's clean subagent (no API key), then:
npx testbotpro judge
```

## Core principles

- **The test writer sees the spec and the public signature, and that is all.** Every function body is
  removed by the TypeScript compiler before the request is built.
- **The oracle comes from your stated intent.** A failing test means the code and your spec disagree,
  not that the test failed to guess what the implementation currently does.
- **Spec-only generation modes:** example-based adversarial tests, seeded property/metamorphic tests
  (fast-check) whose invariants cannot encode what the implementation happens to do, and
  end-to-end tests against a running app: HTTP-level authorization/negative invariants ("user A
  cannot read user B's data") and UI-observable Playwright tests.
- **A failing test is a candidate bug**, surfaced with its assertion diff and the spec claim it violates.
- **Triage runs in two stages.** Stage 1 is mechanical: fail-then-explain, reproduction (kill
  flakes), spec-fidelity checks, and broken-test demotion. Stage 2 is a model classifier
  (spec-violation / spec-ambiguity / test-wrong / environment) that sees only spec-side evidence;
  confidence composes reproduction x fidelity x classifier x claim authority, and only reproduced
  spec-violations of high-authority claims can block a CI gate.
- **Prove it on a benchmark.** Every claim is measured on known-buggy code: bug-catch rate,
  noise/precision, and spec-fidelity. A mutation mode (`benchmark --mutation`) generates many
  labeled mutants per source (Stryker by default, a zero-dependency built-in engine as a fallback)
  and reports the suite's mutation score, so the leaderboard rests on a large labeled set rather than
  a handful of hand-authored bugs.

## Install

Requires Node >= 22.

```bash
npx testbotpro --help
```

Or add it to a project:

```bash
pnpm add -D testbotpro
```

The local tool is **free and needs no API key or account.** An API key is required only when calling
a model provider directly (`run`, `generate`, `classify` without `--list`, and `benchmark`), never
for the in-agent flow below.

## Install the skill

Install the [agent skill](https://github.com/timothyjordan/testbotpro/blob/main/skills/testbotpro/SKILL.md) with one command (delegates to `npx skills add timothyjordan/testbotpro --skill testbotpro` across Claude Code, Antigravity, Cursor, Codex, GitHub Copilot, Gemini CLI, and more, and works in read-only VMs without touching global npm directories):

```bash
npx testbotpro@latest install
```

After installing, run `/testbotpro init` in your coding agent (or ask `"run testbotpro init"` in agents without slash commands). Your agent inspects your existing `AGENTS.md` / `CLAUDE.md` (and global rules), recommends whether to place the rules in the repo or globally and where to merge them, and optionally sets up the post-change stop hook.

Pass `-g` (`npx testbotpro@latest -g install` or `npx testbotpro@latest install -g`) to also install the `testbotpro` CLI globally via `npm install -g testbotpro` and install the skill globally across your coding agents:

```bash
npx testbotpro@latest -g install
```

You can also manage the skill directly with `testbotpro skill` (or `npx skills` directly), forwarding `-g`, `-a <agent>`, `-y`, and any extra `npx skills` flags:

```bash
npx testbotpro skill                       # install the skill (interactive picker via npx skills)
npx testbotpro skill -g -a claude-code -y  # non-interactive global install for one agent
npx testbotpro skill check                 # check whether installed skills are out of date
npx testbotpro skill update                # update installed skills
npx testbotpro skill remove                # remove the testbotpro skill
```

Run `testbotpro install --help` or `testbotpro skill --help` for the full flag list.

## How it activates

Two layers matter here, and only one of them is up to the agent:

- **Authoring** the tests (`plan -> clean subagent -> judge`) is the part an agent chooses to do. The
  skill description, an agent rules file, or a hook can drive that choice.
- **Running** the generated tests is already deterministic. testbotpro emits standard Vitest and
  Playwright files, so once they are committed they run in `pnpm test` and CI like any other test.

Out of the box the authoring pass kicks off when:

- **Your agent reaches for it.** The skill's description tells the agent to use testbotpro whenever it
  authors or updates tests, not only on an explicit ask. Phrases like "adversarially test this", "find
  the bugs my tests miss", "write tests from a different perspective", guarding a diff or PR before
  merge, or "run testbotpro" still trigger it directly.
- **You run the CLI.** Drive `plan -> requests -> judge -> classify -> report` yourself (see Quickstart).

## Make it run on every change

A skill description nudges the agent but cannot force itself to run. To make the authoring pass reliable
instead of best-effort, layer on as much of the following as you want.

### 1. Recommended agent rules

Run `/testbotpro init` in your coding agent to inspect your `AGENTS.md` / `CLAUDE.md`, recommend repo vs. global placement, and wire these rules automatically (plus optionally set up the post-change hook below). Or drop them into your agent's rules file (`AGENTS.md`, `CLAUDE.md`, `.cursorrules`, or the equivalent) manually so the agent invokes the `testbotpro` skill instead of hand-writing tests:

```markdown
## Testing
- Use the `testbotpro` skill to author and update unit, property, and E2E tests (never hand-write tests against the implementation).
- Run it after implementing a plan or code change, deriving specs from the plan, task, PR, or docs rather than the code.
- Treat failing generated tests as candidate bugs to triage; never weaken assertions to make a suite pass.
- Commit generated tests (and remove obsolete ones) so they run in your normal test command.
```

### 2. Opt-in post-change hook

For a deterministic nudge after every change, wire the bundled hook script into your Git workflow
or coding agent. It detects changed source files (skipping tests and `.d.ts`) and reminds you or
the agent to run the pass before wrapping up.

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

Point the command at wherever testbotpro is installed: `node_modules/testbotpro/...` for a project
dependency, or copy
[`harness/claude/hooks/stop-testbotpro.mjs`](https://github.com/timothyjordan/testbotpro/blob/main/harness/claude/hooks/stop-testbotpro.mjs) into your repo
and reference that path. The hook is a reminder; the skill still runs the no-key flow.

### 3. CI gate

In CI there is no agent to author the tests, so the headless path fills and classifies them with a
provider (the one place an API key is needed). Run `testbotpro run` (or the composite GitHub Action)
to plan, generate, judge, classify, and report in one shot. See
[`harness/claude/README.md`](https://github.com/timothyjordan/testbotpro/blob/main/harness/claude/README.md) and [`harness/ci/README.md`](https://github.com/timothyjordan/testbotpro/blob/main/harness/ci/README.md).

## Quickstart (no key, in-agent)

Inside a coding agent (Claude Code, Cursor, Codex, Antigravity, Copilot, and more), the model you
already pay for writes the tests, so there is no API key and no account. The CLI builds the
requests, runs the tests, and does the arithmetic, while a fresh clean subagent that has never seen
your implementation writes the tests. (In CI there is no agent to hand that work to, so `run` calls
a provider to generate and classify tests instead.)

1. **Install the skill once** (Node >= 22, pass `-g` to install globally):

   ```bash
   npx testbotpro@latest install
   ```

2. **Run `/testbotpro init` in your coding agent** (or ask `"run testbotpro init"` in agents
   without slash commands). Your agent inspects your existing `AGENTS.md` / `CLAUDE.md`, recommends
   whether to add the 4-line `## Testing` rule in the repo or globally, applies it after your
   confirmation, and optionally sets up the post-change stop hook. You can also trigger testbotpro
   on demand in chat: ask your agent to *"use testbotpro to adversarially test the functions I
   changed in this branch."*

3. **Approve the spec, then let the clean subagent run.** Your agent drafts a `spec.md` from your
   plan, task, PR or issue, declared types, and docstrings (never the implementation body) and shows
   it to you first. Confirm that the rules you care about sit under `## Should` or
   `## Acceptance criteria`. From there, the skill runs the CLI behind the scenes, spawns a clean
   subagent to write black-box tests, and runs them against your real code.

4. **Triage findings and commit the tests.** Findings land in
   `.testbotpro/work/findings.{md,json,sarif}`, and every confirmed gate-worthy finding also appends
   to `.testbotpro/work/catches.{json,md}` (`testbotpro catches`). The generated files are ordinary
   Vitest and Playwright specs: commit them and they run in your normal test command, whether or not
   testbotpro is installed.

<details>
<summary>Running the CLI steps manually</summary>

```bash
# 0. Optional: scaffold a draft spec from the public signature (no key)
npx testbotpro spec --impl src/clamp.ts --unit clamp --out specs/clamp.md

# 1. Plan: build spec + façade requests (no key)
npx testbotpro plan --unit clamp --impl src/clamp.ts --spec specs/clamp.md --modes adversarial,property

# 2. Generate: dispatch one clean subagent per request
npx testbotpro requests

# 3. Judge: run the tests against the real code, triage, report (no key)
npx testbotpro judge

# 4. Classify + report: fill verdicts, compose confidence (no key)
npx testbotpro classify --list
npx testbotpro report
```

</details>

See [`skills/testbotpro/SKILL.md`](https://github.com/timothyjordan/testbotpro/blob/main/skills/testbotpro/SKILL.md) for the full agent flow,
[`harness/claude/README.md`](https://github.com/timothyjordan/testbotpro/blob/main/harness/claude/README.md) for the exact subagent dispatch, and
[`HOWITWORKS.md`](https://github.com/timothyjordan/testbotpro/blob/main/HOWITWORKS.md) for what each step is doing and why.

## CLI reference

| command | needs a key | what it does |
|---|---|---|
| `spec` | no | Scaffold a DRAFT `spec.md` for a unit from its public signature and JSDoc. Deterministic; the implementation body is never read. `--impl`, `--unit`, `--out`. |
| `plan` | no | Build spec + façade generation requests into the work dir. `--modes adversarial,property,e2e-http,e2e-browser,e2e-cli`. |
| `requests` | no | List planned generation requests for an agent/subagent to fill. |
| `generate` | API providers only | Fill the planned tests with a model provider (anthropic / openai / command). |
| `judge` | no | Run the tests against the implementation, triage, emit findings. |
| `classify` | no with `--list` | List classification requests for the agent (`--list`), or run a provider classifier. |
| `report` | no | Merge verdicts, recompose confidence, rewrite the reports. |
| `catches` | no | Print the persistent catch log: gate-worthy bugs found across every past `report`, the ones your regular test suite never ran. `--json` for the raw log. |
| `run` | yes | `plan -> generate(provider) -> judge -> classify -> report` in one shot, for CI/headless. |
| `capabilities` | no | Print harness capabilities used to choose the generation path. |
| `benchmark` | yes | Run the adversarial-vs-baseline benchmark and render a leaderboard. `--mutation`, `--engine`, `--max-mutants`, `--classify`, `--gate-confidence`. |
| `install` | no | Install the agent skill via `npx skills add`. Pass `-g` (`testbotpro -g install`) to also run `npm install -g testbotpro` and install the skill globally. |
| `skill` | no | Manage the agent skill via `npx skills` (`add`, `remove`, `check`, `update`, `list`). Forwards `-g`, `-a <agent>`, `-y`, and extra flags. |

## Leaderboard

The benchmark measures every claim on known-buggy code; spec-only modes never see the implementation.
`testbotpro benchmark` renders the two views below. Numbers are from a pinned run on the 13-unit
[`ts-mini`](https://github.com/timothyjordan/testbotpro/tree/main/benchmark/corpus/ts-mini) corpus, provider `anthropic`, model `claude-opus-4-8`, measured
2026-06-11.

**Bug-catch** (`testbotpro benchmark --corpus ts-mini`):

| mode | items | bugs caught | bug-catch rate | mean spec-fidelity |
|------|-------|-------------|----------------|--------------------|
| adversarial | 13 | 13 | **100%** | 99% |
| property | 13 | 13 | **100%** | 99% |
| keep-passing control (code only, no spec) | 13 | 0 | **0%** | 62% |

Without ever reading the implementation, spec-only adversarial and property tests caught the injected
bug in **every** unit while staying faithful to the correct code (99% of their tests pass on the
*correct* implementation). The `keep-passing control` (`baseline` mode in `prompts/baseline-impl-aware.md`)
reads only `buggy.ts` without a spec and keeps tests that pass, modeling automated coverage
generators from the 2024 filtered-generation study rather than a coding agent working from a spec. By
construction it catches 0/13 bugs, and its 62% spec-fidelity shows the real cost: 38% of its passing
assertions fail on the correct implementation because they baked the bugs in.

**Mutation score** (`testbotpro benchmark --corpus ts-mini --mutation`):

| mode | items | mean mutation score | mean spec-fidelity |
|------|-------|---------------------|--------------------|
| adversarial | 13 | **95%** | 99% |
| property | 13 | **88%** | 99% |
| control (from correct code) | 13 | 96% | 100% |

Each correct source is mutated into many labeled variants (Stryker by default, a zero-dependency
built-in engine as a fallback); a mutant is "killed" when a test that passes on the correct code fails
on it. The spec-only adversarial suite kills **95%** of mutants while staying faithful to the correct
code, nearly matching the 96% score of a suite written directly from the correct source.

<details>
<summary>Per-unit breakdown (13 units + Stryker mutation scores)</summary>

Each cell shows **bug-catching tests / total tests · spec-fidelity** on the correct code.

| unit | adversarial | property | keep-passing control | Stryker mutants (adversarial) |
|------|-------------|----------|----------------------|-------------------------------|
| [`capitalize`](https://github.com/timothyjordan/testbotpro/tree/main/benchmark/corpus/ts-mini/capitalize) | 4/22 caught · 96% | 4/9 caught · 100% | 0/9 · 67% | 7/7 (100%) |
| [`chunk`](https://github.com/timothyjordan/testbotpro/tree/main/benchmark/corpus/ts-mini/chunk) | 9/19 caught · 100% | 6/10 caught · 100% | 0/9 · 78% | 13/14 (93%) |
| [`clamp`](https://github.com/timothyjordan/testbotpro/tree/main/benchmark/corpus/ts-mini/clamp) | 7/20 caught · 100% | 4/11 caught · 100% | 0/7 · 86% | 7/9 (78%) |
| [`gcd`](https://github.com/timothyjordan/testbotpro/tree/main/benchmark/corpus/ts-mini/gcd) | 14/16 caught · 100% | 10/16 caught · 100% | 0/7 · 14% | 5/5 (100%) |
| [`isLeapYear`](https://github.com/timothyjordan/testbotpro/tree/main/benchmark/corpus/ts-mini/is-leap-year) | 6/21 caught · 100% | 2/7 caught · 100% | 0/5 · 80% | 15/15 (100%) |
| [`isPowerOfTwo`](https://github.com/timothyjordan/testbotpro/tree/main/benchmark/corpus/ts-mini/is-power-of-two) | 2/33 caught · 97% | 2/11 caught · 82% | 0/5 · 80% | 13/13 (100%) |
| [`median`](https://github.com/timothyjordan/testbotpro/tree/main/benchmark/corpus/ts-mini/median) | 4/18 caught · 100% | 2/11 caught · 100% | 0/7 · 71% | 16/17 (94%) |
| [`mod`](https://github.com/timothyjordan/testbotpro/tree/main/benchmark/corpus/ts-mini/mod) | 26/75 caught · 100% | 5/11 caught · 100% | 0/6 · 67% | 4/4 (100%) |
| [`range`](https://github.com/timothyjordan/testbotpro/tree/main/benchmark/corpus/ts-mini/range) | 9/13 caught · 100% | 5/10 caught · 100% | 0/5 · 20% | 6/6 (100%) |
| [`slugify`](https://github.com/timothyjordan/testbotpro/tree/main/benchmark/corpus/ts-mini/slugify) | 6/16 caught · 100% | 3/11 caught · 100% | 0/9 · 67% | 8/11 (73%) |
| [`truncate`](https://github.com/timothyjordan/testbotpro/tree/main/benchmark/corpus/ts-mini/truncate) | 7/14 caught · 100% | 3/7 caught · 100% | 0/7 · 43% | 8/8 (100%) |
| [`uniq`](https://github.com/timothyjordan/testbotpro/tree/main/benchmark/corpus/ts-mini/uniq) | 5/18 caught · 100% | 4/10 caught · 100% | 0/8 · 63% | 7/7 (100%) |
| [`wordCount`](https://github.com/timothyjordan/testbotpro/tree/main/benchmark/corpus/ts-mini/word-count) | 4/17 caught · 100% | 6/13 caught · 100% | 0/8 · 75% | 8/8 (100%) |
| **Total / mean (13)** | **13/13 (100%) · 99%** | **13/13 (100%) · 99%** | **0/13 (0%) · 62%** | **117/124 (95% mean)** |

</details>

Reproduce with `testbotpro benchmark --corpus ts-mini` (add `--mutation` for the second table) and an
`ANTHROPIC_API_KEY` (about $2 to $3 per view at the Opus tier). The run records the provider and model in
`benchmark/results/*-results.json`.

**Classifier precision** (`testbotpro benchmark --corpus ts-mini --classify`): the corpus gives ground
truth for free (a candidate-bug finding that fails on the buggy implementation and passes on the correct
one is a true spec-violation; one that fails on both encodes a wrong test). This mode runs the real
stage-2 classifier over every candidate-bug finding and scores precision (fraction of true violations it
labels `spec-violation`) plus the false-block rate (wrong tests whose composed confidence would still
clear the CI gate). Needs an `ANTHROPIC_API_KEY`; results land in
`benchmark/results/*-classifier-precision.{md,json}`.

## CI (the one keyed path)

In CI there is no agent, so a provider fills the tests. The build blocks only on reproduced,
high-confidence spec-violations, so a red build means a real, reproduced disagreement with your
spec. See
[`harness/ci/README.md`](https://github.com/timothyjordan/testbotpro/blob/main/harness/ci/README.md) and the composite action in
[`action.yml`](https://github.com/timothyjordan/testbotpro/blob/main/action.yml).

```bash
testbotpro run --targets testbotpro.targets.json --provider anthropic --gate-confidence 0.8
```

The provider works with any model: `anthropic`, an OpenAI-compatible endpoint (`openai`), or a
shell-out to any model CLI (`command`). The key lives only here.

## Development

Requires Node >= 22 and pnpm.

```bash
pnpm install
pnpm test:unit      # the tool's own unit tests
pnpm typecheck
pnpm lint
pnpm benchmark      # the adversarial-vs-baseline thesis demo (needs ANTHROPIC_API_KEY)
```

## Analytics

testbotpro collects **anonymous usage analytics** so we can see how it is used and improve
it. It is opt-out, off in CI, and completely inert unless a Google Analytics destination is
configured.

**What is collected:** an anonymous random per-install `client-id` UUID (cached locally under
`~/.config/testbotpro/client-id` or `$XDG_CONFIG_HOME/testbotpro/client-id`), which command ran,
its outcome (success, failure, or error), a per-run session timestamp and command duration, the
testbotpro and Node versions, and the OS platform.
**Never** your source code, spec or test content, file paths, or repository identifiers.

**Opt out** any time on the CLI:

```bash
export TESTBOTPRO_NO_ANALYTICS=1   # or the community standard:
export DO_NOT_TRACK=1
```

Analytics is also disabled automatically when `CI` is set, and a one-time notice is printed on
first use when analytics is active. On the website (`testbotpro.dev`), analytics honors your
browser's Do Not Track (`navigator.doNotTrack`) and Global Privacy Control
(`navigator.globalPrivacyControl`) settings.

## Contributing & Community

Want to contribute or add unit and property testing support for another language (Python, Go, Rust, Ruby, etc.)? See [**CONTRIBUTING.md**](https://github.com/timothyjordan/testbotpro/blob/main/CONTRIBUTING.md) for local setup, the `LanguageAdapter` interface (`src/languages/`), the shared conformance test suite, Conventional Commit expectations, and the PR checklist.

- **Governance:** [GOVERNANCE.md](https://github.com/timothyjordan/testbotpro/blob/main/GOVERNANCE.md) (maintainer model, decision process, and path to area/adapter maintainership)
- **Support & Q&A:** [SUPPORT.md](https://github.com/timothyjordan/testbotpro/blob/main/SUPPORT.md) and [GitHub Discussions](https://github.com/timothyjordan/testbotpro/discussions)
- **Code of Conduct:** [CODE_OF_CONDUCT.md](https://github.com/timothyjordan/testbotpro/blob/main/CODE_OF_CONDUCT.md)
- **Security Policy:** [SECURITY.md](https://github.com/timothyjordan/testbotpro/blob/main/SECURITY.md) (private vulnerability reporting)
- **Changelog:** [CHANGELOG.md](https://github.com/timothyjordan/testbotpro/blob/main/CHANGELOG.md)

## License

Apache-2.0 (see [LICENSE](https://github.com/timothyjordan/testbotpro/blob/main/LICENSE) and [NOTICE](https://github.com/timothyjordan/testbotpro/blob/main/NOTICE)), with an all-permissive dependency graph. Mutation testing uses **Stryker (Apache-2.0)**
by default, with a zero-dependency built-in operator engine as a fallback so the default works with
no extra install. Engines are pluggable through a generic interface, so you can point testbotpro at
any engine you install yourself; testbotpro never bundles a copyleft-licensed tool.
