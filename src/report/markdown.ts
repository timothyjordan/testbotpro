import type { Finding } from '../triage/types.js';

/** Render triaged findings as Markdown for a human reviewer. */
export function renderFindingsMarkdown(findings: Finding[]): string {
  const bugs = findings.filter((f) => f.classification === 'candidate-bug');
  const flaky = findings.filter((f) => f.classification === 'flaky');
  const testWrong = findings.filter((f) => f.classification === 'test-wrong');

  const lines: string[] = ['# testbotpro findings', ''];
  lines.push(
    `**${bugs.length}** candidate bug${bugs.length === 1 ? '' : 's'}` +
      (flaky.length ? ` · ${flaky.length} flaky (demoted)` : '') +
      (testWrong.length ? ` · ${testWrong.length} test-wrong (demoted)` : ''),
    '',
  );

  if (bugs.length === 0) {
    lines.push('_No candidate bugs survived triage._', '');
  }

  for (const f of bugs.sort((a, b) => b.confidence - a.confidence)) {
    lines.push(`## ${f.unit}${f.mode ? ` [${f.mode}]` : ''} — ${f.testName}`);
    lines.push(
      `- **confidence:** ${f.confidence.toFixed(2)} · reproduced ${f.failedRuns}/${f.totalRuns}`,
    );
    if (f.specFidelity.unsupportedLiterals.length > 0) {
      lines.push(
        `- ⚠️ spec-fidelity: asserts ${f.specFidelity.unsupportedLiterals.join(', ')} ` +
          `not found in the spec (may be encoding implementation behavior)`,
      );
    }
    for (const note of f.notes ?? []) {
      lines.push(`- ⚠️ ${note}`);
    }
    if (f.failureMessage) {
      lines.push('', '```', truncate(f.failureMessage, 1200), '```');
    }
    lines.push('');
  }

  if (flaky.length > 0) {
    lines.push('<details><summary>Flaky (non-reproducible) tests</summary>', '');
    for (const f of flaky) {
      lines.push(`- ${f.unit} — ${f.testName} (failed ${f.failedRuns}/${f.totalRuns})`);
    }
    lines.push('', '</details>', '');
  }

  if (testWrong.length > 0) {
    lines.push(
      '<details><summary>Demoted as test-wrong (the failing assertion can never pass)</summary>',
      '',
    );
    for (const f of testWrong) {
      lines.push(`- ${f.unit} — ${f.testName} (broken comparison in the generated test)`);
    }
    lines.push('', '</details>', '');
  }

  return lines.join('\n');
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max)}\n… (truncated)`;
}
