# Antigravity harness shim

How the testbotpro skill drives the no-key generation step under Antigravity.
This is the only Antigravity-specific part; everything else is the portable CLI.

## Capabilities

Antigravity reports `cleanSubagent: true`, `fileDeny: false`, and `confidenceCap: 1.0`
(see `harness/common/capabilities.json`). Each `invoke_subagent` call starts with a fresh
context and the request JSON exposes only `@subject` (never the implementation file path),
so findings keep full confidence.

## Generation: one clean subagent per request

After `testbotpro plan`, get the request list with `testbotpro requests --work <dir>`.
For each entry, dispatch a fresh subagent using `invoke_subagent` with `TypeName: "self"`
and `Model: "inherit"`. The subagent's prompt must pass ONLY the request file path. Do not
paste, summarize, or let it read the implementation.

Dispatch prompt (per request):

> Read ONLY this file: `<requestPath>`. It is JSON with `specText` (the intended
> behavior, your single source of truth), `facade` (the unit's public TypeScript
> declarations), `mode`, and `importSpecifier`. Write a Vitest test file that
> imports the unit from `importSpecifier` (`@subject`) and tests it strictly
> against the spec, including negative ("must not" / "should not") cases and
> boundary values. Do NOT open, read, or infer the implementation. Assert what the
> spec says, not what the code appears to do; a failing test is a success here.
> Write the complete test file to `<testPath>`. Output nothing else.

For `property` requests, append:

> Write property-based tests with fast-check (`import * as fc from 'fast-check'`),
> one property per `it()`, derived from the spec's claims (invariants, idempotence,
> round-trips; negative claims as must-throw properties). DETERMINISM IS MANDATORY:
> every `fc.assert` must pass a fixed `seed` (use 42) and `numRuns` of at most
> 100; an unseeded property is non-reproducible and will be demoted.

For `e2e-http`, `e2e-browser`, and `e2e-cli` requests, follow the same rules in
`SKILL.md` Step 2 (`@target` for HTTP/browser apps, `@cli` for CLIs).

Dispatch multiple independent requests in a single `invoke_subagent` call so they run in
parallel.

## Classification: the host agent is the stage-2 classifier

After `testbotpro judge`, list pending requests with
`testbotpro classify --work <dir> --list`. Each request file holds only spec-side
evidence (spec text, claims with authority, facade, test code, failure message,
reproduction stats), never the implementation, so the host agent may fill these directly
without breaking the barrier: judge the failure against the SPEC, not against the code in
your context. Write a verdict JSON to each entry's `responsePath` (shape documented in
`SKILL.md` step 4), then run `testbotpro report --work <dir>` to compose confidence and
rewrite the findings.

## Skill installation (desktop vs remote VM)

- **Desktop Antigravity:** `npx -y testbotpro skill` detects `~/.gemini/antigravity` and
  installs to `~/.gemini/antigravity/skills/testbotpro/SKILL.md`.
- **Remote Antigravity VMs:** `npx -y testbotpro skill` detects `ANTIGRAVITY_APP_DATA_DIR`
  or `~/.gemini/jetski` and installs to `~/.gemini/skills/testbotpro/SKILL.md` (which
  persists across conversations and repos). Use `npx -y testbotpro skill` rather than
  `npx testbotpro install` when `/usr/local` is read-only.
