# CI integration (the keyed mode)

CI is the one place that needs an API key: no agent is present, so a provider
fills the tests instead of a clean subagent. Findings upload as SARIF (inline on
the PR via code scanning), and the build blocks only on reproduced, high-confidence
candidate bugs so the gate does not cry wolf.

## Quick start (reusable action)

Add a targets file describing what to test, e.g. `testbotpro.targets.json`:

```json
[{ "unit": "clamp", "impl": "src/clamp.ts", "spec": "specs/clamp.md" }]
```

Then a PR workflow:

```yaml
name: testbotpro
on: pull_request
permissions:
  contents: read
  security-events: write # SARIF upload
jobs:
  adversarial-tests:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: timothyjordan/testbotpro@v0 # the composite action (needs the npm publish, M2.6)
        with:
          targets: testbotpro.targets.json
          provider: anthropic # or openai / command
          gate-confidence: '0.8'
        env:
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
```

Swap the provider to stay model-agnostic:

- `provider: openai` with `TESTBOTPRO_BASE_URL`, `TESTBOTPRO_MODEL`, `TESTBOTPRO_API_KEY`.
- `provider: command` with `TESTBOTPRO_GEN_COMMAND` to shell out to any model CLI.
- Timeout overrides: set `TESTBOTPRO_GEN_TIMEOUT_MS` to raise or lower per-request generation timeouts (defaults: 120s for `openai`, 300s for `command`, SDK default for `anthropic`), and `TESTBOTPRO_RUN_TIMEOUT_MS` for sandboxed Vitest/Playwright runs (default 300s).

## What blocks the build

Only candidate bugs (reproduced, spec-derived failing tests) at or above
`gate-confidence` (default 0.8) fail the job. Everything else still appears in the
SARIF report but never blocks.

## Optional: non-blocking PR comment

To post the full findings as a PR comment in addition to code scanning, add a step
that publishes `.testbotpro/work/findings.md` (e.g. with `gh pr comment` or a
sticky-comment action). Keep it non-blocking; the gate is the only thing that
should fail the build.

## Gotcha

`security-events: write` is required for SARIF upload. On forked-PR runs that
permission is restricted by GitHub; for fork coverage, run testbotpro on
`pull_request_target` with the usual caution, or post results as a comment instead.
