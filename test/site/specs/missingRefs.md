# missingRefs

> Which expected strings are absent from `text`?

Signature: `missingRefs(text: string, expected: string[]): string[]`

## Should
- Return the elements of `expected` that do NOT appear as a substring of `text`, in their
  original order.
- Return `[]` when every expected string is present.

## Acceptance criteria
- The result is a subset of `expected`, in order; does not throw.
- An expected string equal to a substring of `text` is treated as present.
