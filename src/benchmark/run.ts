export interface BenchmarkOptions {
  corpus: string;
  out: string;
}

/**
 * Run the adversarial-vs-baseline benchmark and render a leaderboard.
 *
 * Implemented in M0.6 (TJ-682). Stubbed here so the CLI command surface and
 * type-checking are stable while the earlier M0 sub-tasks land.
 */
export async function runBenchmark(_opts: BenchmarkOptions): Promise<void> {
  throw new Error('benchmark is not implemented yet (M0.6 / TJ-682)');
}
