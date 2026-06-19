#!/usr/bin/env node
// Fixture CLI (spec-correct): greet a name passed via --name.
// Contract: `--name X` prints "Hello, X" and exits 0; a missing --name or an
// unknown flag is rejected with a message on stderr and a non-zero exit.
const args = process.argv.slice(2);
const known = new Set(['--name']);
const unknown = args.find((a) => a.startsWith('--') && !known.has(a));
if (unknown) {
  process.stderr.write(`error: unknown flag ${unknown}\n`);
  process.exit(1);
}
const i = args.indexOf('--name');
const name = i >= 0 ? args[i + 1] : undefined;
if (name === undefined || name.startsWith('--')) {
  process.stderr.write('error: --name is required\n');
  process.exit(1);
}
process.stdout.write(`Hello, ${name}\n`);
process.exit(0);
