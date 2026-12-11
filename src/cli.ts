import { readFileSync } from 'node:fs';
import { Command, InvalidArgumentError } from 'commander';
import { NAME, VERSION } from './version.js';
import type { ProviderId } from './generate/providers/types.js';
import { resolveProvider } from './generate/providers/resolve.js';
import { PLANNABLE_MODES, type PlannableMode } from './pipeline/plan.js';
import { resolveNodeModulesPackageDir, resolvePackageTarget } from './pipeline/resolvePackage.js';
import type { TargetInput } from './pipeline/types.js';
import { loadDotenv } from './env.js';
import { maybeFirstRunNotice, trackCommand } from './telemetry.js';

const DEFAULT_WORK = '.testbotpro/work';

interface TargetCliOpts {
  targets?: string;
  unit?: string;
  impl?: string;
  types?: string;
  package?: string;
  spec?: string;
  modes?: string;
}

/** Parse and validate the --modes CSV (default adversarial). */
function resolveModes(raw: string | undefined): PlannableMode[] {
  const modes = (raw ?? 'adversarial').split(',').map((m) => m.trim()).filter(Boolean);
  for (const m of modes) {
    if (!(PLANNABLE_MODES as readonly string[]).includes(m)) {
      throw new Error(`unknown mode "${m}" — valid modes: ${PLANNABLE_MODES.join(', ')}`);
    }
  }
  return modes as PlannableMode[];
}

function parseProbability(value: string): number {
  if (value.trim() === '') {
    throw new InvalidArgumentError('Must be a finite number between 0 and 1.');
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1) {
    throw new InvalidArgumentError('Must be a finite number between 0 and 1.');
  }
  return n;
}

function parsePositiveInt(value: string): number {
  if (value.trim() === '') {
    throw new InvalidArgumentError('Must be a finite integer >= 1.');
  }
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1) {
    throw new InvalidArgumentError('Must be a finite integer >= 1.');
  }
  return n;
}

/** Resolve targets from either a --targets JSON file or single --unit/--impl/--spec flags. */
function resolveTargets(opts: TargetCliOpts): TargetInput[] {
  if (opts.targets) {
    const parsed = JSON.parse(readFileSync(opts.targets, 'utf8')) as TargetInput[];
    if (!Array.isArray(parsed)) throw new Error('--targets file must be a JSON array');
    return parsed;
  }
  if (opts.package && opts.unit && opts.spec) {
    const dir = resolveNodeModulesPackageDir(process.cwd(), opts.package);
    const resolved = resolvePackageTarget(dir);
    if (!resolved) {
      throw new Error(
        `could not resolve types + runtime for package "${opts.package}" under node_modules ` +
          `(is it installed, and does it ship a .d.ts?)`,
      );
    }
    return [{ unit: opts.unit, impl: resolved.impl, types: resolved.types, spec: opts.spec }];
  }
  if (opts.unit && opts.impl && opts.spec) {
    return [{ unit: opts.unit, impl: opts.impl, types: opts.types, spec: opts.spec }];
  }
  throw new Error('provide --targets <file.json>, --package + --unit + --spec, or --unit + --impl + --spec');
}

function addTargetOptions(cmd: Command): Command {
  return cmd
    .option('--targets <file>', 'JSON array of { unit, impl, spec } targets')
    .option('--unit <name>', 'single target: unit name')
    .option('--impl <file>', 'single target: implementation (runtime) file')
    .option('--types <file>', 'single target: file the façade is built from (.d.ts); defaults to --impl')
    .option('--package <name>', 'single target: resolve impl+types from an installed package in node_modules')
    .option('--spec <file>', 'single target: spec markdown file')
    // Derived from PLANNABLE_MODES so the help can never drift from what
    // resolveModes actually accepts: the hardcoded list went stale and hid
    // e2e-http, e2e-browser, and e2e-cli from `--help` through 0.4.0.
    .option('--modes <csv>', `generation modes (${PLANNABLE_MODES.join(', ')})`, 'adversarial')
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
  .version(VERSION)
  .option('-g, --global', 'install globally (for install: also runs npm install -g testbotpro)');

addTargetOptions(
  program
    .command('plan')
    .description('Build spec + façade generation requests into the work dir (no API key).'),
).action(async (opts: TargetCliOpts & { work: string }) => {
  const { runPlan } = await import('./pipeline/plan.js');
  const manifest = await runPlan({
    targets: resolveTargets(opts),
    work: opts.work,
    modes: resolveModes(opts.modes),
  });
  console.log(`Planned ${manifest.units.length} (unit, mode) request(s) into ${opts.work}`);
});

program
  .command('generate')
  .description('Fill the planned tests using a model provider (needs a key for API providers).')
  .option('-w, --work <dir>', 'work directory', DEFAULT_WORK)
  .option('-p, --provider <id>', 'provider id (anthropic | openai | command)')
  .action(async (opts: { work: string; provider?: string }) => {
    loadDotenv();
    const { runGenerate } = await import('./pipeline/generate.js');
    await runGenerate({ work: opts.work }, providerFrom(opts.provider));
    console.log(`Generated tests into ${opts.work}/tests`);
  });

program
  .command('judge')
  .description('Run the produced tests against the implementation, triage, emit findings (no key).')
  .option('-w, --work <dir>', 'work directory', DEFAULT_WORK)
  .option('-r, --reproduce <n>', 'reproduction runs', parsePositiveInt, 3)
  .option(
    '--confidence-cap <n>',
    'cap finding confidence (use on the no-barrier fallback)',
    parseProbability,
  )
  .option(
    '--gate-confidence <n>',
    'block (exit 1) only on bugs at/above this confidence',
    parseProbability,
  )
  .action(
    async (opts: {
      work: string;
      reproduce: number;
      confidenceCap?: number;
      gateConfidence?: number;
    }) => {
      const { runJudge } = await import('./pipeline/judge.js');
      const { shouldFail, DEFAULT_GATE_CONFIDENCE } = await import('./pipeline/gate.js');
      const result = await runJudge({
        work: opts.work,
        reproduce: opts.reproduce,
        confidenceCap: opts.confidenceCap,
      });
      if (shouldFail(result.findings, opts.gateConfidence ?? DEFAULT_GATE_CONFIDENCE)) {
        process.exitCode = 1;
      }
    },
  );

program
  .command('classify')
  .description(
    'Classify candidate-bug findings via a model (provider needs a key; --list for the no-key in-agent path).',
  )
  .option('-w, --work <dir>', 'work directory', DEFAULT_WORK)
  .option('-p, --provider <id>', 'provider id (anthropic | openai | command)')
  .option('--list', 'list pending classification requests as JSON for an agent to fill')
  .option(
    '--gate-confidence <n>',
    'block (exit 1) only on findings at/above this confidence',
    parseProbability,
  )
  .action(
    async (opts: { work: string; provider?: string; list?: boolean; gateConfidence?: number }) => {
      const { listClassifyRequests, runClassify } = await import('./pipeline/classify.js');
      if (opts.list) {
        console.log(JSON.stringify(await listClassifyRequests(opts.work), null, 2));
        return;
      }
      loadDotenv();
      const { ProviderClassifier } = await import('./classify/provider.js');
      const { resolveCompleter } = await import('./generate/providers/resolve.js');
      const completer = resolveCompleter(opts.provider ? { id: opts.provider as ProviderId } : {});
      const n = await runClassify(opts.work, new ProviderClassifier(completer));
      console.log(`Classified ${n} finding(s); merging into the report.`);
      const { runReport } = await import('./pipeline/report.js');
      const { shouldFail, DEFAULT_GATE_CONFIDENCE } = await import('./pipeline/gate.js');
      const result = await runReport({ work: opts.work, gateConfidence: opts.gateConfidence });
      if (shouldFail(result.findings, opts.gateConfidence ?? DEFAULT_GATE_CONFIDENCE)) {
        process.exitCode = 1;
      }
    },
  );

program
  .command('report')
  .description(
    'Merge classification verdicts into the findings, recompose confidence, rewrite reports (no key).',
  )
  .option('-w, --work <dir>', 'work directory', DEFAULT_WORK)
  .option(
    '--gate-confidence <n>',
    'block (exit 1) only on findings at/above this confidence',
    parseProbability,
  )
  .action(async (opts: { work: string; gateConfidence?: number }) => {
    const { runReport } = await import('./pipeline/report.js');
    const { shouldFail, DEFAULT_GATE_CONFIDENCE } = await import('./pipeline/gate.js');
    const result = await runReport({ work: opts.work, gateConfidence: opts.gateConfidence });
    if (shouldFail(result.findings, opts.gateConfidence ?? DEFAULT_GATE_CONFIDENCE)) {
      process.exitCode = 1;
    }
  });

program
  .command('catches')
  .description(
    "Print the persistent catch log: gate-worthy bugs testbotpro found that never ran in the project's own test suite (no key).",
  )
  .option('-w, --work <dir>', 'work directory', DEFAULT_WORK)
  .option('--json', 'print the raw catch log as JSON instead of Markdown')
  .action(async (opts: { work: string; json?: boolean }) => {
    const { readCatchLog, renderCatchLogMarkdown } = await import('./pipeline/catches.js');
    const log = await readCatchLog(opts.work);
    console.log(opts.json ? JSON.stringify(log, null, 2) : renderCatchLogMarkdown(log.catches));
  });

program
  .command('capabilities')
  .description('Print harness capabilities used to choose the in-agent generation path.')
  .option('--harness <id>', 'harness id (claude-code | antigravity | codex | cursor)')
  .action(async (opts: { harness?: string }) => {
    const { getCapabilities, listHarnesses } = await import('./harness/capabilities.js');
    const out = opts.harness
      ? getCapabilities(opts.harness)
      : Object.fromEntries(listHarnesses().map((h) => [h, getCapabilities(h)]));
    console.log(JSON.stringify(out, null, 2));
  });

program
  .command('requests')
  .description('List planned generation requests (for an agent/subagent to fill).')
  .option('-w, --work <dir>', 'work directory', DEFAULT_WORK)
  .action(async (opts: { work: string }) => {
    const { listRequests } = await import('./pipeline/manifest.js');
    console.log(JSON.stringify(await listRequests(opts.work), null, 2));
  });

addTargetOptions(
  program
    .command('run')
    .description('plan -> generate(provider) -> judge -> classify -> report in one shot (CI/headless).')
    .option('-p, --provider <id>', 'provider id (anthropic | openai | command)')
    .option('-r, --reproduce <n>', 'reproduction runs', parsePositiveInt, 3)
    .option('--confidence-cap <n>', 'cap finding confidence', parseProbability)
    .option(
      '--gate-confidence <n>',
      'block (exit 1) only on bugs at/above this confidence',
      parseProbability,
    ),
).action(
  async (
    opts: TargetCliOpts & {
      work: string;
      provider?: string;
      reproduce: number;
      confidenceCap?: number;
      gateConfidence?: number;
    },
  ) => {
    loadDotenv();
    const { runPipeline } = await import('./pipeline/run.js');
    const { ProviderClassifier } = await import('./classify/provider.js');
    const { shouldFail, DEFAULT_GATE_CONFIDENCE } = await import('./pipeline/gate.js');
    const provider = resolveProvider(opts.provider ? { id: opts.provider as ProviderId } : {});
    // With a provider in hand, the same model also classifies (one key, all steps).
    const classifier = new ProviderClassifier(provider);
    const result = await runPipeline(
      {
        targets: resolveTargets(opts),
        work: opts.work,
        modes: resolveModes(opts.modes),
        reproduce: opts.reproduce,
        confidenceCap: opts.confidenceCap,
        gateConfidence: opts.gateConfidence,
      },
      provider,
      classifier,
    );
    if (shouldFail(result.findings, opts.gateConfidence ?? DEFAULT_GATE_CONFIDENCE)) {
      process.exitCode = 1;
    }
  },
);

program
  .command('benchmark')
  .description('Run the adversarial-vs-baseline benchmark on a corpus and render a leaderboard.')
  .option('-c, --corpus <name>', 'corpus to run', 'ts-mini')
  .option('--out <dir>', 'directory to write results into', 'benchmark/results')
  .option('--only <csv>', 'restrict to these corpus item names (by directory)')
  .option('--mutation', 'mutation mode: score each suite by mutants killed (the eval spine)')
  .option('--engine <id>', 'mutation engine (stryker | builtin); default stryker')
  .option('--max-mutants <n>', 'cap mutants scored per source', parsePositiveInt)
  .option(
    '--classify',
    'classifier-precision mode: score the stage-2 classifier against corpus ground truth (needs a real provider key)',
  )
  .option(
    '--gate-confidence <n>',
    'confidence a wrong test must clear to count as a false block (classify mode)',
    parseProbability,
  )
  .action(
    async (opts: {
      corpus: string;
      out: string;
      only?: string;
      mutation?: boolean;
      engine?: string;
      maxMutants?: number;
      classify?: boolean;
      gateConfidence?: number;
    }) => {
      loadDotenv();
      const { runBenchmark } = await import('./benchmark/run.js');
      await runBenchmark({
        corpus: opts.corpus,
        out: opts.out,
        only: opts.only?.split(',').map((s) => s.trim()).filter(Boolean),
        mutation: opts.mutation,
        engine: opts.engine as 'stryker' | 'builtin' | undefined,
        maxMutants: opts.maxMutants,
        classify: opts.classify,
        gateConfidence: opts.gateConfidence,
      });
    },
  );

program
  .command('spec')
  .description("Emit a DRAFT spec.md from a unit's public contract (types + JSDoc). Deterministic, no key.")
  .requiredOption('--impl <file>', 'implementation file to derive the contract from')
  .requiredOption('--unit <name>', 'exported function to scaffold a spec for')
  .option('--out <file>', 'write the spec.md here (default: print to stdout)')
  .action(async (opts: { impl: string; unit: string; out?: string }) => {
    const { scaffoldSpec } = await import('./spec/scaffold.js');
    const { markdown } = scaffoldSpec({ implPath: opts.impl, unit: opts.unit });
    if (opts.out) {
      const { writeFile } = await import('node:fs/promises');
      await writeFile(opts.out, markdown, 'utf8');
      console.log(`Wrote draft spec for "${opts.unit}" to ${opts.out}`);
    } else {
      process.stdout.write(markdown);
    }
  });

interface SkillCliOpts {
  global?: boolean;
  agent: string[];
  yes?: boolean;
}

/** Flags shared by `skill` and `install` (both delegate to `npx -y skills`). */
function addSkillFlags(cmd: Command): Command {
  return cmd
    .allowUnknownOption(true)
    .option('-g, --global', 'install globally (for install: also runs npm install -g testbotpro)')
    .option(
      '-a, --agent <name>',
      'target coding agent (repeatable, forwarded to npx skills)',
      (v: string, acc: string[]) => [...acc, v],
      [],
    )
    .option('-y, --yes', 'skip confirmation prompts (forwarded to npx skills)');
}

function shimOptsFrom(opts: SkillCliOpts, extraArgs: string[]) {
  const rootGlobal = Boolean((program.opts() as { global?: boolean }).global);
  return {
    global: Boolean(opts.global || rootGlobal),
    agent: opts.agent,
    yes: opts.yes,
    extraArgs,
  };
}

addSkillFlags(
  program
    .command('skill [action] [extraArgs...]')
    .description(
      'Manage the testbotpro agent skill via npx skills (add, remove, check, update, list).',
    ),
).action(async (action: string | undefined, extraArgs: string[], opts: SkillCliOpts) => {
  const { resolveSkillInvocation, runSkillShim } = await import('./skill/shim.js');
  const resolved = resolveSkillInvocation(action, extraArgs);
  const code = await runSkillShim(resolved.action, shimOptsFrom(opts, resolved.extraArgs));
  if (code !== 0) process.exitCode = code;
});

addSkillFlags(
  program
    .command('install [extraArgs...]')
    .description(
      'Install the testbotpro agent skill via npx skills (pass -g to also run npm install -g testbotpro).',
    ),
).action(async (extraArgs: string[], opts: SkillCliOpts) => {
  const { runInstallShim } = await import('./skill/shim.js');
  const code = await runInstallShim(shimOptsFrom(opts, extraArgs));
  if (code !== 0) process.exitCode = code;
});

// Anonymous usage analytics (opt-out, off in CI, inert until a GA destination is set).
let invokedCommand = 'unknown';
program.hook('preAction', (_thisCommand, actionCommand) => {
  invokedCommand = actionCommand.name();
});

// Honor analytics opt-out flags in .env / .env.local before printing the
// first-run notice or sending telemetry. Opt-out flags only disable behavior.
loadDotenv(process.cwd(), ['TESTBOTPRO_NO_ANALYTICS', 'DO_NOT_TRACK']);
maybeFirstRunNotice();

const commandStartedAt = performance.now();

program
  .parseAsync(process.argv)
  .then(async () => {
    const outcome = process.exitCode && process.exitCode !== 0 ? 'failure' : 'success';
    const engagement_time_msec = Math.max(1, Math.round(performance.now() - commandStartedAt));
    await trackCommand(invokedCommand, { outcome, engagement_time_msec });
  })
  .catch(async (err: unknown) => {
    const engagement_time_msec = Math.max(1, Math.round(performance.now() - commandStartedAt));
    await trackCommand(invokedCommand, { outcome: 'error', engagement_time_msec });
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
