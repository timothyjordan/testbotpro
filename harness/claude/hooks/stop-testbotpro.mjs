#!/usr/bin/env node
// Opt-in post-change hook (TEMPLATE). Detects changed source files and nudges the
// developer or coding agent to run the testbotpro skill (no API key). A hook is a
// shell command and cannot spawn subagents, so it never generates tests itself.
//
// Output formats:
//   --plain / --format plain     plain text (Git pre-commit, Husky, lefthook; set TESTBOTPRO_BASE_REF=origin/main for pre-push)
//   --format antigravity         { "decision": "continue", "reason": "..." } (.agents/hooks.json Stop)
//   --format cursor              { "followup_message": "..." } (.cursor/hooks.json stop)
//   --format json (default)      { "systemMessage": "..." } (Claude Code Stop)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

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

function changedSourceFiles(cwd) {
  const base = process.env.TESTBOTPRO_BASE_REF || 'HEAD';
  if (!isValidBaseRef(base)) return [];
  const execOpts = {
    ...(cwd ? { cwd } : {}),
    encoding: 'utf8',
    maxBuffer: MAX_GIT_BUFFER,
    stdio: ['ignore', 'pipe', 'ignore'],
  };
  let diffOut;
  try {
    diffOut = execFileSync(
      'git',
      ['diff', '--name-only', '--relative', base, '--', ...SOURCE_GLOBS],
      execOpts,
    );
  } catch {
    return [];
  }

  let untrackedOut = '';
  try {
    untrackedOut = execFileSync(
      'git',
      ['ls-files', '--others', '--exclude-standard', '--', ...SOURCE_GLOBS],
      execOpts,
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

function readStdinJson() {
  if (process.stdin.isTTY) return null;
  let raw;
  try {
    raw = readFileSync(0, 'utf8').trim();
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * In Cursor `stop` hook mode, returning `followup_message` auto-prompts the
 * agent again. Skip emitting a follow-up when Cursor reports a repeat loop
 * (`loop_count > 0`) or a non-completed stop (`status` set and !== 'completed').
 */
function shouldSkipCursorFollowup(payload) {
  if (!payload) return false;
  if (typeof payload.loop_count === 'number' && payload.loop_count > 0) return true;
  if (typeof payload.status === 'string' && payload.status !== 'completed') return true;
  return false;
}

/**
 * In Antigravity `Stop` hook mode, returning `{ decision: "continue", reason }`
 * re-enters the execution loop. Skip continuing when `continuationActive` is true,
 * `executionNum > 0`, or the turn ended for a reason other than normal completion
 * (`NO_TOOL_CALL`), so the agent is nudged at most once per turn.
 */
function shouldSkipAntigravityContinue(payload) {
  if (!payload) return false;
  if (payload.continuationActive === true) return true;
  if (typeof payload.executionNum === 'number' && payload.executionNum > 0) return true;
  if (typeof payload.terminationReason === 'string' && payload.terminationReason !== 'NO_TOOL_CALL') {
    return true;
  }
  return false;
}

const format = resolveFormat(process.argv.slice(2));
const stdinPayload = format === 'cursor' || format === 'antigravity' ? readStdinJson() : null;

if (format === 'cursor' && shouldSkipCursorFollowup(stdinPayload)) process.exit(0);
if (format === 'antigravity' && shouldSkipAntigravityContinue(stdinPayload)) {
  process.stdout.write('{}\n');
  process.exit(0);
}

// Antigravity runs hooks with cwd = directory containing hooks.json (e.g. `.agents/`),
// passing the workspace path in `payload.cwd` on stdin.
const gitCwd =
  format === 'antigravity' && stdinPayload && typeof stdinPayload.cwd === 'string' && stdinPayload.cwd
    ? stdinPayload.cwd
    : undefined;

const files = changedSourceFiles(gitCwd);
if (files.length === 0) {
  if (format === 'antigravity') process.stdout.write('{}\n');
  process.exit(0);
}

const message =
  `testbotpro: ${files.length} source file(s) changed without an independent adversarial ` +
  `pass. Consider running the testbotpro skill (spec-only, no API key) before wrapping up:\n` +
  files.slice(0, 10).map((f) => `  - ${f}`).join('\n');

if (format === 'plain') {
  process.stdout.write(`${message}\n`);
} else if (format === 'antigravity') {
  process.stdout.write(JSON.stringify({ decision: 'continue', reason: message }) + '\n');
} else if (format === 'cursor') {
  process.stdout.write(JSON.stringify({ followup_message: message }) + '\n');
} else {
  process.stdout.write(JSON.stringify({ systemMessage: message }) + '\n');
}
process.exit(0);
