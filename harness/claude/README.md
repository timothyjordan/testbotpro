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
> declarations), and `importSpecifier`. Write a Vitest test file that imports the
> unit from `importSpecifier` and tests it strictly against the spec, including
> negative ("should not") cases and boundaries. Do NOT open or infer the
> implementation. Assert what the spec says, not what the code appears to do. A
> failing test is a success here. Write the complete test file to `<testPath>`.
> Output nothing else.

Run the subagents in parallel where the harness allows; each is independent.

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

## CI mode

No agent is present in CI, so a provider fills the tests (the one place a key is
needed). See `harness/ci/README.md` and the composite action in `action.yml`.
