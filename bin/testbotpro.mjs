#!/usr/bin/env node
// Thin launcher so `testbotpro` works as an installed bin.
// In dev we run the TS sources directly via tsx (see package.json scripts).
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { spawn } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const entry = resolve(here, '../src/cli.ts');

const child = spawn(
  process.execPath,
  ['--import', 'tsx', entry, ...process.argv.slice(2)],
  { stdio: 'inherit' },
);
child.on('exit', (code) => process.exit(code ?? 0));
