# analyticsDisabled

> Whether analytics is switched off by an opt-out signal.

Signature: `analyticsDisabled(env?: NodeJS.ProcessEnv): boolean`

## Should
- Return `true` if any of `env.TESTBOTPRO_NO_ANALYTICS`, `env.DO_NOT_TRACK`, or `env.CI` is
  a "truthy" flag: present and, after trimming and lower-casing, not one of `""`, `"0"`,
  `"false"`, `"off"`, `"no"`.
- Return `false` when none of those are set, or when all present values are falsy (e.g.
  `"0"`, `"false"`, `"off"`).
- Read only the passed `env` object.

## Acceptance criteria
- Returns a boolean and does not throw.
- `DO_NOT_TRACK=1` alone yields `true`; `CI=true` alone yields `true`; an empty env yields `false`.
