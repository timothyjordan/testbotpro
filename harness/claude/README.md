# Claude Code harness shim

How the testbotpro skill drives the no-key generation step under Claude Code.
This is the only Claude-specific part; everything else is the portable CLI.

## Capabilities

Claude Code reports `cleanSubagent: true` and `fileDeny: true` (see
`harness/common/capabilities.json`). It can spawn a subagent with an isolated
context, so the black-box barrier is structural and findings keep full confidence.

## Generation: one clean subagent per request

After `testbotpro plan`, get the request list with `testbotpro requests --work <dir>`.
For each entry, dispatch a subagent with the Task tool. The subagent's context must
contain ONLY the request file. Do not paste, summarize, or let it read the
implementation.

Dispatch prompt (per request):

> Read ONLY this file: `<requestPath>`. It is JSON with `specText` (the intended
> behavior, your single source of truth), `facade` (the unit's public TypeScript
> declarations), `mode`, and `importSpecifier`. Write a Vitest test file that
> imports the unit from `importSpecifier` and tests it strictly against the
> spec, including negative ("should not") cases and boundaries. Do NOT open or
> infer the implementation. Assert what the spec says, not what the code appears
> to do. A failing test is a success here. Write the complete test file to
> `<testPath>`. Output nothing else.

For `property` requests, append:

> Write property-based tests with fast-check (`import * as fc from
> 'fast-check'`), one property per `it()`, derived from the spec's claims
> (invariants, idempotence, round-trips, negative claims as must-throw
> properties). DETERMINISM IS MANDATORY: every `fc.assert` must pass a fixed
> `seed` (use 42) and `numRuns` of at most 100; an unseeded property cannot be
> reproduced and will be demoted.

For `e2e-http` requests, the unit is a running app: the subagent imports it from
`@target` and writes HTTP tests, with cross-user authorization as the headline
("log in as A, attempt B's resource, assert denied"). For `e2e-browser`
requests it writes Playwright specs (`@playwright/test`) driving the UI for
user-observable claims; the app base URL is preconfigured. Judge boots the app
and resets state between reproduction runs; the browser mode degrades to a
non-blocking environment result when no browser is installed.

Run the subagents in parallel where the harness allows; each is independent.

## Classification: the host agent is the stage-2 classifier

After `testbotpro judge`, list pending requests with
`testbotpro classify --work <dir> --list`. Each request file holds only
spec-side evidence (spec text, claims with authority, façade, test code,
failure message, reproduction stats), never the implementation, so the main
agent may fill these directly without breaking the barrier: judge the failure
against the SPEC, not against the code in your context. Write a verdict JSON to
each entry's `responsePath` (shape documented in SKILL.md step 4), then run
`testbotpro report --work <dir>` to compose confidence and rewrite the
findings. Subagents work too and add isolation, but are not required for this
step.

## Fallback

If a future harness cannot spawn a clean subagent, write the tests in the main
session under the same instructions, then pass the reported cap to judge
(`--confidence-cap`) and tell the user the barrier was advisory, not structural.

## Auto-after-task (Stop hook)

A hook is a shell command and cannot spawn subagents, so it does not generate
tests itself. Instead, `harness/claude/hooks/stop-testbotpro.mjs` detects changed
source files when the agent stops and nudges it to run the skill (which then does
the no-key plan -> subagent -> judge flow). Opt in via `settings.json`:

```json
{
  "hooks": {
    "Stop": [
      { "hooks": [ { "type": "command", "command": "node harness/claude/hooks/stop-testbotpro.mjs" } ] }
    ]
  }
}
```

The path above is relative to this repo. In your own project the hook ships inside the installed
package, so point the command at `node_modules/testbotpro/harness/claude/hooks/stop-testbotpro.mjs` (or
copy the file into your repo). See the "Make it run on every change" section of the top-level README.

## CI mode

No agent is present in CI, so a provider fills the tests (the one place a key is
needed). See `harness/ci/README.md` and the composite action in `action.yml`.
