# Spec: python-demo-cli

## Should

- `greet <name>` prints `Hello, <name>!` and exits with code 0.
- `--version` prints `py-demo 1.0.0` and exits with code 0.

## Must not

- Unknown flags or arguments must not exit with code 0; they must exit with a non-zero exit code.
