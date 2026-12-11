<p align="center">
  <img src="site/assets/banner.svg" alt="Test Bot Pro: adversarial testing agent" width="600">
</p>

<p align="center">
  <strong>adversarial testing agent</strong><br>
  <a href="https://www.npmjs.com/package/testbotpro">npm</a> ·
  <a href="HOWITWORKS.md">how it works</a> ·
  Apache-2.0 · Node ≥ 22 · <em>alpha</em>
</p>

# testbotpro (alpha)

**An adversarial testing suite.** A separate pass, optionally on a separate model, that writes
unit and E2E tests from a genuinely *independent perspective*, deliberately probing both what your
code **should** do and what it **should not** do. It exists to catch the bugs nobody thought of
during planning, the ones a same-agent "write code, write tests that pass" loop bakes in instead of
catching.

> **Status:** the unit path, property mode, the staged triage classifier, the E2E adversary (HTTP
> and Playwright), and the mutation-scored benchmark are all shipped and verified. Filling the
> published leaderboard with pinned-model numbers is the remaining polish step.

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

For the full mechanism, read [**HOWITWORKS.md**](HOWITWORKS.md): how the barrier is built, which of
its layers are enforced and which are honest gaps, and how a finding earns the right to fail a
build.

## What it works on

- **Unit and property tests: TypeScript or JavaScript.** A JSDoc-typed `.js` file works as well as a
  `.ts` one. An untyped file still works, with a thinner signature, so the spec carries more of the
  oracle.
- **E2E tests: any language.** For `e2e-http`, `e2e-cli`, and `e2e-browser`, your app is started by a
  command you supply and driven over HTTP, the command line, or a browser, so a Python, Go, or Ruby
  service qualifies. An HTTP target prints `TESTBOTPRO_PORT=<n>` when it listens and serves a health
  route plus a reset route.
- **Running the generated tests: Node 22 or newer**, whatever the subject is written in. testbotpro
  emits standard Vitest and Playwright files, so they run in your normal test command.

For non-TypeScript projects, copy
[`examples/targets.e2e-http.example.json`](examples/targets.e2e-http.example.json) or
[`examples/targets.e2e-cli.example.json`](examples/targets.e2e-cli.example.json) to `targets.json`,
write the spec file it references, point `start` (or `bin`) and `appDir` at your app, then run:

```bash
npx testbotpro plan --targets targets.json --modes e2e-http   # or --modes e2e-cli
# Fill tests with your coding agent's clean subagent (no API key), then:
npx testbotpro judge
```

## Core principles

- **The test writer sees the spec and the public signature, and that is all.** Every function body is
  removed by the TypeScript compiler before the request is built.
- **The oracle comes from your stated intent.** (See above, this is the whole point.)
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

The local tool is **free and needs no API key or account.** A key is required only for the headless
CI path (one provider call per test), never for the in-agent flow below.

## Install the skill

Install the [agent skill](skills/testbotpro/SKILL.md) with one command (delegates to `npx skills add timothyjordan/testbotpro --skill testbotpro` across 75+ coding agents, and works in read-only VMs without touching global npm directories):

```bash
npx testbotpro install
```

Pass `-g` (`npx testbotpro -g install` or `npx testbotpro install -g`) to also install the `testbotpro` CLI globally via `npm install -g testbotpro` and install the skill globally across your coding agents:

```bash
npx testbotpro -g install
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

Drop these into your agent's rules file (`CLAUDE.md`, `AGENTS.md`, `.cursorrules`, or the equivalent) so
the agent treats testbotpro as the default way to write tests:

```markdown
## Testing rules
- Author and update tests with testbotpro, never by hand. Derive the oracle from the spec/intent
  (task, plan, PR/issue, docstrings, types, README), never from the implementation body.
- Per change: pick the changed units, write a spec.md per unit from intent (the plan you already
  wrote is a valid source; the implementation body never is), then run
  testbotpro plan -> requests -> judge -> classify -> report. Dispatch one clean subagent per request.
- Treat a failing generated test as a candidate bug to triage (spec-violation, spec-ambiguity, or
  test-wrong), not as noise to delete.
- Run the generated Vitest/Playwright files with your normal test command before every commit.
```

### 2. Opt-in Stop hook

For a deterministic nudge after every change, wire the bundled Stop hook into Claude Code's
`settings.json`. It detects changed source files (skipping tests and `.d.ts`) and reminds the agent to
run the pass before wrapping up:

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

Point the command at wherever testbotpro is installed: `node_modules/testbotpro/...` for a project
dependency, or copy
[`harness/claude/hooks/stop-testbotpro.mjs`](harness/claude/hooks/stop-testbotpro.mjs) into your repo
and reference that path. The hook is a reminder; the skill still runs the no-key flow.

### 3. CI gate

In CI there is no agent to author the tests, so the headless path fills them with a provider (the one
place an API key is needed). Run `testbotpro run` (or the composite GitHub Action) to plan, generate,
and judge in one shot. See [`harness/claude/README.md`](harness/claude/README.md) and
[`harness/ci/README.md`](harness/ci/README.md).

## Quickstart (no key, in-agent)

Inside a coding agent (Claude Code and similar), the model that writes the tests is the agent you
already pay for, so no key is needed. In this flow no model runs inside the CLI: it builds the
requests, runs the tests, and does the arithmetic, while every step that needs judgment belongs to
the agent. The tests themselves are written by a fresh subagent that has never seen your code. (In
CI there is no agent to hand that work to, so `generate` and `run` call a provider instead. That is
the one path that needs a key, and it sees the same request file a subagent would.)

**Start with the spec, because the spec is the oracle.** Write one `spec.md` per unit from intent:
the task, the plan you already worked out with your agent, the PR or issue, docstrings, declared
types, the README. Never from the implementation body. Your agent can do this for you and should
show you the result before going further.

```bash
# 0. Optional: scaffold a draft spec from the public signature (no key)
testbotpro spec --impl src/clamp.ts --unit clamp --out specs/clamp.md
```

The draft proposes only what the signature and the docstring reveal, and it files everything under
the weakest headings. Promote the claims that matter to `## Should` or `## Acceptance criteria`,
since only those carry enough authority to fail a build, and add the acceptance criteria from your
plan or issue. Then run the pipeline:

```bash
# 1. Plan: build spec + façade requests (no key)
testbotpro plan --unit clamp --impl src/clamp.ts --spec specs/clamp.md --modes adversarial,property

# 2. Generate: the agent dispatches one clean subagent per request
testbotpro requests            # list the requests for the agent to fill

# 3. Judge: run the tests against the real code, triage, report (no key)
testbotpro judge

# 4. Classify + report: the agent fills verdicts, confidence composes (no key)
testbotpro classify --list
testbotpro report
```

**What you end up with.** testbotpro replaces hand-writing tests rather than adding a second suite
on top of them: your agent writes the spec, a clean subagent writes the tests. The files it produces
are standard Vitest and Playwright specs, so once you commit them they run in your normal test
command and in CI like anything else you wrote, whether or not testbotpro is installed. If you
already have a suite, these join it.

Findings land in `.testbotpro/work/findings.{md,json,sarif}`. Every gate-worthy finding `report`
confirms also lands in `.testbotpro/work/catches.{json,md}`, a persistent, append-only log across runs,
so `testbotpro catches` always shows the running tally of bugs your regular test suite never ran. See
[`skills/testbotpro/SKILL.md`](skills/testbotpro/SKILL.md) for the full agent flow, [`harness/claude/README.md`](harness/claude/README.md)
for the exact subagent dispatch, and [`HOWITWORKS.md`](HOWITWORKS.md) for what each step is doing and
why.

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
| `run` | yes | `plan -> generate(provider) -> judge` in one shot, for CI/headless. |
| `capabilities` | no | Print harness capabilities used to choose the generation path. |
| `benchmark` | yes | Run the adversarial-vs-baseline benchmark and render a leaderboard. `--mutation`, `--engine`, `--max-mutants`, `--classify`, `--gate-confidence`. |
| `install` | no | Install the agent skill via `npx skills add`. Pass `-g` (`testbotpro -g install`) to also run `npm install -g testbotpro` and install the skill globally. |
| `skill` | no | Manage the agent skill via `npx skills` (`add`, `remove`, `check`, `update`, `list`). Forwards `-g`, `-a <agent>`, `-y`, and extra flags. |

## Leaderboard

The benchmark measures every claim on known-buggy code; generation never sees the implementation.
`testbotpro benchmark` renders the two views below. Numbers are from a pinned run on the 13-unit
`ts-mini` corpus, provider `anthropic`, model `claude-opus-4-8`, measured 2026-06-11.

**Bug-catch** (`testbotpro benchmark --corpus ts-mini`):

| mode | items | bugs caught | bug-catch rate | mean spec-fidelity |
|------|-------|-------------|----------------|--------------------|
| adversarial | 13 | 13 | **100%** | 99% |
| property | 13 | 13 | **100%** | 99% |
| baseline | 13 | 0 | **0%** | 62% |

The story: spec-only adversarial and property tests caught the injected bug in **every** unit while
staying faithful to the correct code (99% of their tests pass on the *correct* implementation). The
baseline (the conventional "write tests against the code, keep the ones that pass" approach) caught
**none** of the bugs, and its 62% spec-fidelity shows why: more than a third of its tests fail on the
correct code, because they baked the bug into the oracle.

**Mutation score** (`testbotpro benchmark --corpus ts-mini --mutation`):

| mode | items | mean mutation score | mean spec-fidelity |
|------|-------|---------------------|--------------------|
| adversarial | 13 | **95%** | 99% |
| property | 13 | **88%** | 99% |
| baseline | 13 | 96% | 100% |

Each correct source is mutated into many labeled variants (Stryker by default, a zero-dependency
built-in engine as a fallback); a mutant is "killed" when a test that passes on the correct code fails
on it. The spec-only adversarial suite kills **95%** of mutants while staying faithful to the correct
code. Unlike the bug-catch view, the baseline scores well here: in mutation mode it is generated from
the *correct* source, so there is no planted bug for it to encode. That is the point of having both
views: mutation score measures absolute thoroughness, while the bug-catch table measures the thing
that matters in practice, catching a real bug the author already shipped.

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
[`harness/ci/README.md`](harness/ci/README.md) and the composite action in
[`action.yml`](action.yml).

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

**Opt out** any time, honored on the CLI and the website:

```bash
export TESTBOTPRO_NO_ANALYTICS=1   # or the community standard:
export DO_NOT_TRACK=1
```

Analytics is also disabled automatically when `CI` is set. A one-time notice is printed on
first use when analytics is active.

**Configuring the destination (maintainers).** Open-source clone-and-builds ship inert because
no GA4 destination is configured in the repository. Official npm publishes bake in the GA4
destination at publish time from GitHub Actions secrets (and honor the opt-out flags and `CI`
above). Secrets are never committed: they live only in GitHub Actions secrets and a local,
gitignored `.env.local`.

- CLI (GA4 Measurement Protocol): the GA4 measurement id and Measurement Protocol API secret
  are baked into `dist/` at publish time by `scripts/inject-telemetry-config.mjs`, which reads
  `GA4_MEASUREMENT_ID` and `GA4_MP_API_SECRET` from the environment. Set them once as repo
  secrets so the publish workflow can bake them:

  ```bash
  gh secret set GA4_MEASUREMENT_ID   # value: G-XXXXXXXXXX
  gh secret set GA4_MP_API_SECRET    # GA4 -> Admin -> Data streams -> Measurement Protocol API secrets
  ```

  To exercise it locally, put the same two keys in `.env.local` at the repo root; the injector
  reads it (real env vars win). When both are absent, the generated config is null and the CLI
  stays inert.
- Website (GA4): set `PUBLIC_GA_ID` as a Cloudflare Workers Builds environment
  variable and set the build command to `node scripts/site/inject-analytics.mjs`. It generates
  `site/analytics.js` and injects a deferred same-origin script tag at deploy time only, so
  the committed source stays clean and agent-readable.

## Contributing

Want to contribute or add unit and property testing support for another language (Python, Go, Rust, Ruby, etc.)? See [**CONTRIBUTING.md**](CONTRIBUTING.md) for local setup, the `LanguageAdapter` interface (`src/languages/`), the shared conformance test suite, and the PR checklist.

## License

Apache-2.0, with an all-permissive dependency graph. Mutation testing uses **Stryker (Apache-2.0)**
by default, with a zero-dependency built-in operator engine as a fallback so the default works with
no extra install. Engines are pluggable through a generic interface, so you can point testbotpro at
any engine you install yourself; testbotpro never bundles a copyleft-licensed tool.
