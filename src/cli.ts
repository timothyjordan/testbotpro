import { readFileSync } from 'node:fs';
import { Command } from 'commander';
import { NAME, VERSION } from './version.js';
import type { ProviderId } from './generate/providers/types.js';
import { resolveProvider } from './generate/providers/resolve.js';
import type { TargetInput } from './pipeline/types.js';

const DEFAULT_WORK = '.testbotpro/work';

interface TargetCliOpts {
  targets?: string;
  unit?: string;
  impl?: string;
  spec?: string;
}

/** Resolve targets from either a --targets JSON file or single --unit/--impl/--spec flags. */
function resolveTargets(opts: TargetCliOpts): TargetInput[] {
  if (opts.targets) {
    const parsed = JSON.parse(readFileSync(opts.targets, 'utf8')) as TargetInput[];
    if (!Array.isArray(parsed)) throw new Error('--targets file must be a JSON array');
    return parsed;
  }
  if (opts.unit && opts.impl && opts.spec) {
    return [{ unit: opts.unit, impl: opts.impl, spec: opts.spec }];
  }
  throw new Error('provide --targets <file.json>, or all of --unit, --impl, and --spec');
}

function addTargetOptions(cmd: Command): Command {
  return cmd
    .option('--targets <file>', 'JSON array of { unit, impl, spec } targets')
    .option('--unit <name>', 'single target: unit name')
    .option('--impl <file>', 'single target: implementation file')
    .option('--spec <file>', 'single target: spec markdown file')
    .option('-w, --work <dir>', 'work directory', DEFAULT_WORK);
}

function providerFrom(id: string | undefined) {
  return id ? resolveProvider({ id: id as ProviderId }) : undefined;
}

const program = new Command();
program
  .name(NAME)
  .description(
    'Adversarial testing suite — writes tests from a spec-only, independent perspective ' +
      'to catch bugs the author/planner missed.',
  )
  .version(VERSION);

addTargetOptions(
  program
    .command('plan')
    .description('Build spec + façade generation requests into the work dir (no API key).'),
).action(async (opts: TargetCliOpts & { work: string }) => {
  const { runPlan } = await import('./pipeline/plan.js');
  const manifest = await runPlan({ targets: resolveTargets(opts), work: opts.work });
  console.log(`Planned ${manifest.units.length} unit(s) into ${opts.work}`);
});

program
  .command('generate')
  .description('Fill the planned tests using a model provider (needs a key for API providers).')
  .option('-w, --work <dir>', 'work directory', DEFAULT_WORK)
  .option('-p, --provider <id>', 'provider id (anthropic | openai | command)')
  .action(async (opts: { work: string; provider?: string }) => {
    const { runGenerate } = await import('./pipeline/generate.js');
    await runGenerate({ work: opts.work }, providerFrom(opts.provider));
    console.log(`Generated tests into ${opts.work}/tests`);
  });

program
  .command('judge')
  .description('Run the produced tests against the implementation, triage, emit findings (no key).')
  .option('-w, --work <dir>', 'work directory', DEFAULT_WORK)
  .option('-r, --reproduce <n>', 'reproduction runs', (v) => Number(v), 3)
  .action(async (opts: { work: string; reproduce: number }) => {
    const { runJudge } = await import('./pipeline/judge.js');
    const result = await runJudge({ work: opts.work, reproduce: opts.reproduce });
    if (result.findings.some((f) => f.classification === 'candidate-bug')) process.exitCode = 1;
  });

addTargetOptions(
  program
    .command('run')
    .description('plan -> generate(provider) -> judge in one shot (CI/headless).')
    .option('-p, --provider <id>', 'provider id (anthropic | openai | command)')
    .option('-r, --reproduce <n>', 'reproduction runs', (v) => Number(v), 3),
).action(async (opts: TargetCliOpts & { work: string; provider?: string; reproduce: number }) => {
  const { runPipeline } = await import('./pipeline/run.js');
  const result = await runPipeline(
    { targets: resolveTargets(opts), work: opts.work, reproduce: opts.reproduce },
    providerFrom(opts.provider),
  );
  if (result.findings.some((f) => f.classification === 'candidate-bug')) process.exitCode = 1;
});

program
  .command('benchmark')
  .description('Run the adversarial-vs-baseline benchmark on a corpus and render a leaderboard.')
  .option('-c, --corpus <name>', 'corpus to run', 'ts-mini')
  .option('--out <dir>', 'directory to write results into', 'benchmark/results')
  .action(async (opts: { corpus: string; out: string }) => {
    const { runBenchmark } = await import('./benchmark/run.js');
    await runBenchmark(opts);
  });

program.parseAsync(process.argv).catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
