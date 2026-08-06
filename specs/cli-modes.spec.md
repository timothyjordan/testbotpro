# `testbotpro` CLI: generation-mode selection

Spec for the `--modes` flag on the commands that plan generation work
(`plan`, and any command sharing the same target options). Authored from intent:
the declared `PlannableMode` type, the CLI's documented purpose, and the
requirement that a user can discover every available mode without reading source.

## Purpose

`--modes` selects which generation strategies testbotpro plans for a target. A
user who runs `--help` should be able to learn every mode the CLI will accept.
Help output is the only discovery surface the CLI offers; if a mode is accepted
but unlisted, it is effectively unavailable to anyone not reading the source.

## Supported modes

The complete set of plannable generation modes:

- `adversarial`
- `property`
- `e2e-http`
- `e2e-browser`
- `e2e-cli`

`baseline` is deliberately NOT plannable: it is the implementation-aware
comparison arm used by the benchmark, and planning it would ship implementation
source through the barrier.

## Claims

1. **Help enumerates every accepted mode.** The `--modes` entry in `plan --help`
   names each of the five supported modes above. No mode is accepted by the
   parser but absent from help.

2. **Help and parser agree in both directions.** Every mode listed in the
   `--modes` help text is accepted by the parser, and every mode the parser
   accepts appears in the help text. Neither list is a superset of the other.

3. **Default is `adversarial`.** Omitting `--modes` plans the adversarial mode
   only.

4. **Unknown modes are rejected with a usable message.** Passing a mode outside
   the supported set fails rather than silently ignoring the value, and the
   error names the valid modes so the user can correct the call.

5. **Multiple modes are comma-separated.** `--modes` takes a CSV; surrounding
   whitespace around an entry does not change how it is parsed.

6. **`--help` exits successfully.** Requesting help is not an error: it exits
   with code 0 and writes usage to stdout.

## Non-claims

- The spec does not fix the ORDER in which modes appear in help text.
- The spec does not fix the exact wording around the list, only that each mode
  name is present.
- The spec does not cover what each mode generates; that belongs to the
  per-mode specs.
