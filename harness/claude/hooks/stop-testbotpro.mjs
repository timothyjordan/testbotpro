#!/usr/bin/env node
// Opt-in post-change hook (TEMPLATE). Detects changed source files and nudges the
// developer or coding agent to run the testbotpro skill (no API key). A hook is a
// shell command and cannot spawn subagents, so it never generates tests itself.
//
// Output formats:
//   --plain / --format plain   plain text (Git pre-commit/pre-push, Husky, lefthook)
//   --format cursor            { "followup_message": "..." } (.cursor/hooks.json)
//   --format json (default)    { "systemMessage": "..." } (Gemini CLI AfterAgent, Claude Code Stop)
import { execFileSync } from 'node:child_process';

const SOURCE_GLOBS = ['*.ts', '*.tsx', '*.js', '*.jsx', '*.mjs', '*.cjs'];

function isValidBaseRef(ref) {
  return typeof ref === 'string' && ref.length > 0 && !ref.startsWith('-') && !/[\0\r\n]/.test(ref);
}

function isSourceFile(filePath) {
  return (
    Boolean(filePath) &&
    !filePath.includes('.test.') &&
    !filePath.includes('.spec.') &&
    !filePath.endsWith('.d.ts') &&
    !filePath.endsWith('.d.mts') &&
    !filePath.endsWith('.d.cts')
  );
}

const MAX_GIT_BUFFER = 10 * 1024 * 1024;

function changedSourceFiles() {
  const base = process.env.TESTBOTPRO_BASE_REF || 'HEAD';
  if (!isValidBaseRef(base)) return [];
  let diffOut;
  try {
    diffOut = execFileSync(
      'git',
      ['diff', '--name-only', '--relative', base, '--', ...SOURCE_GLOBS],
      {
        encoding: 'utf8',
        maxBuffer: MAX_GIT_BUFFER,
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
  } catch {
    return [];
  }

  let untrackedOut = '';
  try {
    untrackedOut = execFileSync(
      'git',
      ['ls-files', '--others', '--exclude-standard', '--', ...SOURCE_GLOBS],
      {
        encoding: 'utf8',
        maxBuffer: MAX_GIT_BUFFER,
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
  } catch {
    // Do not let an untracked-files listing failure (e.g. ENOBUFS) hide tracked diff results.
  }

  const combined = [...diffOut.split('\n'), ...untrackedOut.split('\n')].filter(isSourceFile);
  return [...new Set(combined)];
}

function resolveFormat(argv) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--plain') return 'plain';
    if (arg === '--format' && argv[i + 1]) return argv[i + 1];
    if (arg.startsWith('--format=')) return arg.slice('--format='.length);
  }
  return 'json';
}

const format = resolveFormat(process.argv.slice(2));
const files = changedSourceFiles();
if (files.length === 0) process.exit(0);

const message =
  `testbotpro: ${files.length} source file(s) changed without an independent adversarial ` +
  `pass. Consider running the testbotpro skill (spec-only, no API key) before wrapping up:\n` +
  files.slice(0, 10).map((f) => `  - ${f}`).join('\n');

if (format === 'plain') {
  process.stdout.write(`${message}\n`);
} else if (format === 'cursor') {
  process.stdout.write(JSON.stringify({ followup_message: message }) + '\n');
} else {
  process.stdout.write(JSON.stringify({ systemMessage: message }) + '\n');
}
process.exit(0);
