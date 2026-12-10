import type { Finding } from '../triage/types.js';

/** Render triaged findings as Markdown for a human reviewer. */
export function renderFindingsMarkdown(findings: Finding[]): string {
  // candidate-bug = stage-1 only; spec-violation = stage-2 confirmed. Both are
  // the headline. Ambiguities are questions, not bugs; the rest is demoted.
  const bugs = findings.filter(
    (f) => f.classification === 'candidate-bug' || f.classification === 'spec-violation',
  );
  const ambiguities = findings.filter((f) => f.classification === 'spec-ambiguity');
  const flaky = findings.filter((f) => f.classification === 'flaky');
  const testWrong = findings.filter((f) => f.classification === 'test-wrong');
  const environment = findings.filter((f) => f.classification === 'environment');

  const lines: string[] = ['# testbotpro findings', ''];
  const violations = bugs.filter((f) => f.classification === 'spec-violation').length;
  lines.push(
    `**${bugs.length}** candidate bug${bugs.length === 1 ? '' : 's'}` +
      (violations ? ` (${violations} classified spec-violation)` : '') +
      (ambiguities.length ? ` · ${ambiguities.length} spec-ambiguit${ambiguities.length === 1 ? 'y' : 'ies'}` : '') +
      (flaky.length ? ` · ${flaky.length} flaky (demoted)` : '') +
      (testWrong.length ? ` · ${testWrong.length} test-wrong (demoted)` : '') +
      (environment.length ? ` · ${environment.length} environment (demoted)` : ''),
    '',
  );

  if (bugs.length === 0) {
    lines.push('_No candidate bugs survived triage._', '');
  }

  for (const f of bugs.sort((a, b) => b.confidence - a.confidence)) {
    lines.push(`## ${f.unit}${f.mode ? ` [${f.mode}]` : ''} — ${f.testName}`);
    lines.push(
      `- **${f.classification}** · confidence ${f.confidence.toFixed(2)} · reproduced ${f.failedRuns}/${f.totalRuns}`,
    );
    if (f.classifier?.status === 'ok') {
      if (f.classifier.violatedClaimId) {
        lines.push(`- violates claim \`${f.classifier.violatedClaimId}\``);
      }
      if (f.classifier.rationale) lines.push(`- ${f.classifier.rationale}`);
    }
    if (f.classifier?.status === 'invalid') {
      lines.push(`- ⚠️ classifier output invalid (confidence capped): ${f.classifier.reason}`);
    }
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

  if (ambiguities.length > 0) {
    lines.push('## Specification ambiguities (questions, never blocking)', '');
    for (const f of ambiguities) {
      lines.push(`### ${f.unit}${f.mode ? ` [${f.mode}]` : ''} — ${f.testName}`);
      if (f.classifier?.violatedClaimId) {
        lines.push(`- concerns claim \`${f.classifier.violatedClaimId}\``);
      }
      if (f.classifier?.rationale) lines.push(`- ${f.classifier.rationale}`);
      lines.push('');
    }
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
      lines.push(
        `- ${f.unit} — ${f.testName}` +
          (f.classifier?.rationale ? `: ${f.classifier.rationale}` : ' (broken comparison in the generated test)'),
      );
    }
    lines.push('', '</details>', '');
  }

  if (environment.length > 0) {
    lines.push('<details><summary>Demoted as environment failures</summary>', '');
    for (const f of environment) {
      const detail = f.classifier?.rationale ?? f.failureMessage?.split('\n', 1)[0];
      lines.push(`- ${f.unit} — ${f.testName}` + (detail ? `: ${detail}` : ''));
    }
    lines.push('', '</details>', '');
  }

  return lines.join('\n');
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max)}\n… (truncated)`;
}
