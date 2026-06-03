#!/usr/bin/env node
// Launcher for the `testbotpro` bin. Runs the TypeScript sources via tsx, resolved
// from THIS package's own dependencies so it works under npx and pnpm's nested
// node_modules layout (not just when tsx is hoisted to the consumer's root).
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const entry = resolve(here, '../src/cli.ts');

const require = createRequire(import.meta.url);
let tsxImport = 'tsx';
try {
  tsxImport = pathToFileURL(require.resolve('tsx')).href;
} catch {
  // fall back to the bare specifier (resolved from cwd)
}

const child = spawn(process.execPath, ['--import', tsxImport, entry, ...process.argv.slice(2)], {
  stdio: 'inherit',
});
child.on('exit', (code) => process.exit(code ?? 0));
