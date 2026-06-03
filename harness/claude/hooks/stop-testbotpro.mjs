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
import { execSync } from 'node:child_process';

function changedSourceFiles() {
  try {
    const base = process.env.TESTBOTPRO_BASE_REF || 'HEAD';
    const out = execSync(`git diff --name-only ${base} -- '*.ts' '*.tsx'`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.split('\n').filter((f) => f && !f.includes('.test.') && !f.endsWith('.d.ts'));
  } catch {
    return [];
  }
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
