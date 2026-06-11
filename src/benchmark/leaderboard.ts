import type { ItemScore, ModeSummary } from './score.js';

export interface LeaderboardInput {
  corpus: string;
  summaries: ModeSummary[];
  scoresByMode: Record<string, ItemScore[]>;
}

/** Render the benchmark leaderboard — the product's core thesis demo. */
export function renderLeaderboard(input: LeaderboardInput): string {
  const lines: string[] = [];
  lines.push(`# testbotpro benchmark — ${input.corpus}`, '');

  const isMutation = input.summaries.some((s) => s.meanMutationScore !== undefined);
  if (isMutation) {
    lines.push('| mode | items | mean mutation score | mean spec-fidelity |');
    lines.push('|------|-------|---------------------|--------------------|');
    for (const s of input.summaries) {
      lines.push(
        `| ${s.mode} | ${s.items} | ${pct(s.meanMutationScore ?? 0)} | ${pct(s.meanSpecFidelity)} |`,
      );
    }
    lines.push('');
    const adv = input.summaries.find((s) => s.mode === 'adversarial');
    const prop = input.summaries.find((s) => s.mode === 'property');
    if (adv?.meanMutationScore !== undefined) {
      lines.push(
        `> **Mutation score:** the spec-only adversarial suite killed ` +
          `**${pct(adv.meanMutationScore)}** of injected mutants` +
          (prop?.meanMutationScore !== undefined
            ? ` (property mode: **${pct(prop.meanMutationScore)}**)`
            : '') +
          ` while keeping spec-fidelity at **${pct(adv.meanSpecFidelity)}** — it catches arbitrary ` +
          `behaviour changes without encoding the implementation.`,
        '',
      );
    }
    return lines.join('\n') + renderPerItem(input);
  }

  lines.push('| mode | items | bugs caught | bug-catch rate | mean spec-fidelity |');
  lines.push('|------|-------|-------------|----------------|--------------------|');
  for (const s of input.summaries) {
    lines.push(
      `| ${s.mode} | ${s.items} | ${s.bugsCaught} | ${pct(s.bugCatchRate)} | ${pct(s.meanSpecFidelity)} |`,
    );
  }
  lines.push('');

  const adv = input.summaries.find((s) => s.mode === 'adversarial');
  const prop = input.summaries.find((s) => s.mode === 'property');
  const base = input.summaries.find((s) => s.mode === 'baseline');
  if (adv && base) {
    lines.push(
      `> **Thesis:** adversarial spec-only caught **${pct(adv.bugCatchRate)}** of injected bugs` +
        (prop ? ` (property mode: **${pct(prop.bugCatchRate)}**)` : '') +
        ` vs the baseline's **${pct(base.bugCatchRate)}**. ` +
        `Spec-fidelity (tests that pass on the *correct* code): ` +
        `adversarial **${pct(adv.meanSpecFidelity)}**` +
        (prop ? `, property **${pct(prop.meanSpecFidelity)}**` : '') +
        `, baseline **${pct(base.meanSpecFidelity)}**. ` +
        `A low baseline spec-fidelity is the "keep only passing tests" pathology — its tests bake ` +
        `the bug in.`,
      '',
    );
  }

  return lines.join('\n') + renderPerItem(input);
}

/** Per-item detail tables, branching on whether this was a mutation run. */
function renderPerItem(input: LeaderboardInput): string {
  const lines: string[] = [];
  const isMutation = input.summaries.some((s) => s.meanMutationScore !== undefined);
  for (const mode of Object.keys(input.scoresByMode)) {
    lines.push('', `## ${mode} — per item`, '');
    if (isMutation) {
      lines.push('| unit | tests | mutants killed | mutation score | spec-fidelity |');
      lines.push('|------|-------|----------------|----------------|---------------|');
      for (const s of input.scoresByMode[mode] ?? []) {
        lines.push(
          `| ${s.unit} | ${s.totalTests} | ${s.mutantsKilled ?? 0}/${s.mutantsTotal ?? 0} | ${pct(s.mutationScore ?? 0)} | ${pct(s.specFidelity)} |`,
        );
      }
    } else {
      lines.push('| unit | tests | bug-catching tests | bug caught | spec-fidelity |');
      lines.push('|------|-------|--------------------|------------|---------------|');
      for (const s of input.scoresByMode[mode] ?? []) {
        lines.push(
          `| ${s.unit} | ${s.totalTests} | ${s.bugCatchingTests.length} | ${s.bugCaught ? '✅' : '❌'} | ${pct(s.specFidelity)} |`,
        );
      }
    }
  }
  return lines.join('\n');
}

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}
