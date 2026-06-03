import { Command } from 'commander';
import { NAME, VERSION } from './version.js';

const program = new Command();

program
  .name(NAME)
  .description(
    'Adversarial testing suite — writes tests from a spec-only, independent perspective ' +
      'to catch bugs the author/planner missed.',
  )
  .version(VERSION);

program
  .command('benchmark')
  .description('Run the adversarial-vs-baseline benchmark on a corpus and render a leaderboard.')
  .option('-c, --corpus <name>', 'corpus to run', 'ts-mini')
  .option('--out <dir>', 'directory to write results into', 'benchmark/results')
  .action(async (opts: { corpus: string; out: string }) => {
    // Implemented in M0.6 (TJ-682). Wired here so the command surface is stable.
    const { runBenchmark } = await import('./benchmark/run.js');
    await runBenchmark(opts);
  });

program.parseAsync(process.argv).catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
