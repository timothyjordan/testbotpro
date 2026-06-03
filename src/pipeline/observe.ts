import type { TestRunResult } from '../sandbox/execute.js';
import type { CaseObservation } from '../triage/types.js';

/** Fold N reproduction runs into one observation per test case (for triage). */
export function buildObservations(runs: TestRunResult[]): CaseObservation[] {
  const names = new Set<string>();
  for (const r of runs) for (const c of r.cases) names.add(c.name);

  return [...names].map((name) => {
    const statuses = runs.map(
      (r) => r.cases.find((c) => c.name === name)?.status ?? 'failed',
    );
    const failing = runs
      .flatMap((r) => r.cases)
      .find((c) => c.name === name && c.status === 'failed');
    return { name, statuses, failureMessage: failing?.failureMessage };
  });
}
