# isValidGaId

> Is `id` a plausible GA4 measurement id?

Signature: `isValidGaId(id: string): boolean`

## Should
- Return `true` iff `id` is a non-empty string of length at most 40 whose characters are all
  in `[A-Za-z0-9_-]` (letters, digits, underscore, hyphen). Example: `G-ABC123`.
- Return `false` for the empty string, for strings longer than 40 characters, and for any
  string containing another character (space, `.`, `:`, `/`, `"`, `<`, `>`, etc.).

## Acceptance criteria
- Returns a boolean; does not throw for string inputs.
