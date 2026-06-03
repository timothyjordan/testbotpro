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
  lines.push('| mode | items | bugs caught | bug-catch rate | mean spec-fidelity |');
  lines.push('|------|-------|-------------|----------------|--------------------|');
  for (const s of input.summaries) {
    lines.push(
      `| ${s.mode} | ${s.items} | ${s.bugsCaught} | ${pct(s.bugCatchRate)} | ${pct(s.meanSpecFidelity)} |`,
    );
  }
  lines.push('');

  const adv = input.summaries.find((s) => s.mode === 'adversarial');
  const base = input.summaries.find((s) => s.mode === 'baseline');
  if (adv && base) {
    lines.push(
      `> **Thesis:** adversarial spec-only caught **${pct(adv.bugCatchRate)}** of injected bugs ` +
        `vs the baseline's **${pct(base.bugCatchRate)}**. ` +
        `Spec-fidelity (tests that pass on the *correct* code): ` +
        `adversarial **${pct(adv.meanSpecFidelity)}**, baseline **${pct(base.meanSpecFidelity)}**. ` +
        `A low baseline spec-fidelity is the "keep only passing tests" pathology — its tests bake ` +
        `the bug in.`,
      '',
    );
  }

  // Per-item detail.
  for (const mode of Object.keys(input.scoresByMode)) {
    lines.push(`## ${mode} — per item`, '');
    lines.push('| unit | tests | bug-catching tests | bug caught | spec-fidelity |');
    lines.push('|------|-------|--------------------|------------|---------------|');
    for (const s of input.scoresByMode[mode] ?? []) {
      lines.push(
        `| ${s.unit} | ${s.totalTests} | ${s.bugCatchingTests.length} | ${s.bugCaught ? '✅' : '❌'} | ${pct(s.specFidelity)} |`,
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}
