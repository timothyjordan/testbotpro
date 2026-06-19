#!/usr/bin/env node
// Fixture CLI (buggy): same greet tool, but it skips all validation. A missing
// --name prints "Hello, undefined" and still exits 0, and unknown flags are
// ignored. A spec-correct test must catch the missing-name case.
const args = process.argv.slice(2);
const i = args.indexOf('--name');
const name = i >= 0 ? args[i + 1] : undefined;
process.stdout.write(`Hello, ${name}\n`);
process.exit(0);
