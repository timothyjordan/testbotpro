import type { Classification, Finding } from '../triage/types.js';

/** Findings from one package's pipeline run. */
export interface PackageFindings {
  package: string;
  findings: Finding[];
}

/** A finding tagged with the package it came from. */
export interface TaggedFinding extends Finding {
  package: string;
}

/** Triage priority: the things a human should look at first come first. */
const CLASS_ORDER: Classification[] = [
  'spec-violation',
  'candidate-bug',
  'spec-ambiguity',
  'environment',
  'flaky',
  'test-wrong',
  'passed',
];

function classRank(c: Classification): number {
  const i = CLASS_ORDER.indexOf(c);
  return i === -1 ? CLASS_ORDER.length : i;
}

/**
 * Flatten findings across a sweep into one triage queue: tag each with its
 * package, dedupe identical findings (same package/unit/mode/test/failure), and
 * sort by triage priority then confidence (highest first). Pure and offline.
 */
export function aggregateFindings(input: PackageFindings[]): {
  findings: TaggedFinding[];
  markdown: string;
} {
  const out: TaggedFinding[] = [];
  const seen = new Set<string>();
  for (const { package: pkg, findings } of input) {
    for (const f of findings) {
      const key = `${pkg}|${f.unit}|${f.mode ?? ''}|${f.testName}|${f.failureMessage ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ ...f, package: pkg });
    }
  }
  out.sort((a, b) => {
    const byClass = classRank(a.classification) - classRank(b.classification);
    return byClass !== 0 ? byClass : (b.confidence ?? 0) - (a.confidence ?? 0);
  });
  return { findings: out, markdown: renderQueue(out) };
}

function renderQueue(findings: TaggedFinding[]): string {
  const lines: string[] = [
    '# testbotpro sweep — triage queue',
    '',
    `**${findings.length}** candidate findings, highest-priority first.`,
    '',
    '| package | unit | mode | classification | confidence | reproduced | test |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const f of findings) {
    lines.push(
      `| ${f.package} | ${f.unit} | ${f.mode ?? ''} | ${f.classification} | ` +
        `${(f.confidence ?? 0).toFixed(2)} | ${f.failedRuns}/${f.totalRuns} | ${f.testName} |`,
    );
  }
  return lines.join('\n') + '\n';
}
