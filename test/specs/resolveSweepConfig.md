# resolveSweepConfig

Resolves the efficacy-study sweep's CLI flags from an argv tail (the tokens
after the script name) into a `SweepConfig`. Pure and total over ordinary
string-array inputs.

Flags and defaults:

- `--packages <path>`: string, default `packages.json`.
- `--out <dir>`: string, default `results`.
- `--limit <n>`: number, default `1000`.
- `--exports <n>`: number, default `5`.

## Should

- Always return an object with all four keys present: `packagesFile`, `outDir`,
  `pkgLimit`, `exportCap`.
- With an empty argv, return exactly the defaults:
  `{ packagesFile: 'packages.json', outDir: 'results', pkgLimit: 1000, exportCap: 5 }`.
- For a string flag (`--packages`, `--out`) present with a following value token,
  set that field to the following token. Example: `['--packages', 'ai-packages.json']`
  yields `packagesFile === 'ai-packages.json'`.
- For a numeric flag (`--limit`, `--exports`) present with a numeric following
  token, set that field to the parsed number. Example: `['--limit', '7']` yields
  `pkgLimit === 7`.
- When a flag is absent, that field takes its default.
- When a flag is the last token (no following value), that field takes its
  default rather than consuming nothing.
- When a flag's following token is itself another flag (begins with `--`), treat
  the flag as having no value: the field takes its default. Example:
  `['--packages', '--limit', '3']` yields `packagesFile === 'packages.json'` and
  `pkgLimit === 3`.
- For a numeric flag whose following token is not a finite number, the field
  takes its default. Example: `['--limit', 'abc']` yields `pkgLimit === 1000`.
- When the same flag appears more than once, the last occurrence wins.

## Acceptance criteria

- Pure: does not mutate the input argv array and does not read process state.
- Total: does not throw for any `string[]` input.
- The numeric fields are always JavaScript numbers; the string fields are always
  strings.

## Notes

- Do not assume any behavior for inputs that are not `string[]`; the declared
  input type is `string[]`.
