#!/usr/bin/env node
// Auto-after-task hook (TEMPLATE, opt-in). Wire into Claude Code settings.json as
// a Stop hook. It does NOT generate tests itself (a hook is a shell command and
// cannot spawn subagents). It detects changed source files and nudges the agent to
// run the testbotpro skill, which does the no-key plan -> subagent -> judge flow.
//
// settings.json:
//   "hooks": {
//     "Stop": [
//       { "hooks": [ { "type": "command",
//         "command": "node harness/claude/hooks/stop-testbotpro.mjs" } ] }
//     ]
//   }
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

const files = changedSourceFiles();
if (files.length === 0) process.exit(0);

// A Stop hook can surface a system message back to the agent.
const message =
  `testbotpro: ${files.length} source file(s) changed without an independent adversarial ` +
  `pass. Consider running the testbotpro skill (spec-only, no API key) before wrapping up:\n` +
  files.slice(0, 10).map((f) => `  - ${f}`).join('\n');

process.stdout.write(JSON.stringify({ systemMessage: message }) + '\n');
process.exit(0);
