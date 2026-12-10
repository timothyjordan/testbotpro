import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { renderContract } from '../e2e/contract.js';
import { TARGET_HANDLE_SIGNATURE } from '../e2e/targetHelper.js';
import { ProviderClassifier } from '../classify/provider.js';
import type { Classifier } from '../classify/types.js';
import { resolveProvider, readProviderSpecFromEnv } from '../generate/providers/resolve.js';
import { DEFAULT_ANTHROPIC_MODEL } from '../generate/providers/anthropic.js';
import type { Completer } from '../generate/providers/types.js';
import type { GenerationMode, TestGenerator } from '../generate/types.js';
import { resolveMutationEngine, type MutationEngineId } from '../mutation/resolve.js';
import type { MutationEngine } from '../mutation/types.js';
import { DEFAULT_GATE_CONFIDENCE } from '../pipeline/gate.js';
import { findProjectRoot, runGeneratedTest, type TestRunResult } from '../sandbox/execute.js';
import { generateFacade } from '../sandbox/facade.js';
import { runGeneratedE2ETest } from '../sandbox/executeE2E.js';
import {
  renderClassifierPrecisionReport,
  scoreClassifierPrecision,
  summarizeClassifierPrecision,
  type ClassifierPrecisionScore,
  type ClassifierPrecisionSummary,
} from './classifierPrecision.js';
import { loadCorpus, isE2EItem, type E2ECorpusItem, type UnitCorpusItem } from './corpus.js';
import { renderLeaderboard } from './leaderboard.js';
import { scoreItem, summarizeMode, type CaseStatus, type ItemScore } from './score.js';

export interface BenchmarkOptions {
  corpus: string;
  out: string;
  /** Reproduction runs against the buggy impl (kills flaky failures). Default 3. */
  reproduce?: number;
  /** Restrict to these corpus item names (by directory). Default: all. */
  only?: string[];
  /**
   * Mutation mode: ignore each unit's single buggy.ts and instead generate many
   * labeled mutants from correct.ts, scoring each mode's suite by mutation score
   * (mutants killed / total). e2e items are skipped.
   */
  mutation?: boolean;
  /** Mutation engine id (default stryker, fallback builtin). */
  engine?: MutationEngineId;
  /** Cap mutants scored per source (CI smoke subset). Default: all. */
  maxMutants?: number;
  /**
   * Classifier-precision mode: score the stage-2 classifier against corpus
   * ground truth instead of running the bug-catch leaderboard. Needs a real
   * provider key (the classifier calls the model). e2e items are skipped.
   */
  classify?: boolean;
  /** Confidence a wrong-test finding must clear to count as a false block (classify mode). */
  gateConfidence?: number;
}

const MODES: GenerationMode[] = ['adversarial', 'property', 'baseline'];

/**
 * The thesis demo. For each corpus item and each mode, generate tests, run them
 * against the buggy impl (N times for reproduction) and the correct impl (for
 * spec-fidelity), score, and render a leaderboard.
 *
 * The generator only ever sees the spec + façade (adversarial) or the buggy
 * source (baseline) — never the correct implementation. The eval enforces the
 * same black-box barrier as the product: no eval-peeking.
 */
export interface BenchmarkProvenance {
  /** Provider id used for generation, or 'injected' when a generator was passed in (tests). */
  provider: string;
  /** Effective model string (pinned for reproducibility), or null when not applicable. */
  model: string | null;
  /** Mutation engine id, when this was a mutation run. */
  mutationEngine: string | null;
}

/** Record exactly what produced these numbers, so a published leaderboard is reproducible. */
function describeProvenance(
  injected: TestGenerator | undefined,
  opts: BenchmarkOptions,
): BenchmarkProvenance {
  const mutationEngine = opts.mutation ? (opts.engine ?? 'stryker') : null;
  if (injected) return { provider: 'injected', model: null, mutationEngine };
  const spec = readProviderSpecFromEnv();
  const model = spec.model ?? (spec.id === 'anthropic' ? DEFAULT_ANTHROPIC_MODEL : null);
  return { provider: spec.id, model, mutationEngine };
}

export async function runBenchmark(
  opts: BenchmarkOptions,
  generatorArg?: TestGenerator,
  classifierArg?: Classifier,
): Promise<{
  markdown: string;
  scoresByMode: Record<string, ItemScore[]>;
  classifierPrecision?: ClassifierPrecisionSummary[];
}> {
  if (opts.mutation && opts.classify) {
    throw new Error('--mutation and --classify are mutually exclusive');
  }

  const generator = generatorArg ?? resolveProvider();
  if (opts.classify) {
    return runClassifierPrecisionBenchmark(opts, generator, classifierArg);
  }
  const provenance = describeProvenance(generatorArg, opts);
  const all = loadCorpus(opts.corpus);
  const items = opts.only ? all.filter((i) => opts.only!.includes(i.name)) : all;
  const reproduce = opts.reproduce ?? 3;
  const scoresByMode: Record<string, ItemScore[]> = {};
  const engine = opts.mutation ? await resolveMutationEngine({ id: opts.engine }) : undefined;

  console.log(
    `Running benchmark "${opts.corpus}" — ${items.length} items${opts.mutation ? ' (mutation)' : ''}`,
  );

  for (const item of items) {
    if (opts.mutation && isE2EItem(item)) {
      console.log(`  ${item.unit}: skipped (mutation mode is not applicable to e2e targets)`);
      continue;
    }
    // Unit items run the full mode contrast; e2e items run their single mode.
    const modes: GenerationMode[] = isE2EItem(item) ? ['e2e-http'] : MODES;
    for (const mode of modes) {
      const score = isE2EItem(item)
        ? await scoreE2E(generator, item, reproduce)
        : opts.mutation
          ? await scoreMutation(generator, item, mode, engine!, opts.maxMutants)
          : await scoreUnit(generator, item, mode, reproduce);
      (scoresByMode[mode] ??= []).push(score);
      console.log(
        opts.mutation
          ? `  ${item.unit} [${mode}]: mutation score ` +
              `${Math.round((score.mutationScore ?? 0) * 100)}% ` +
              `(${score.mutantsKilled}/${score.mutantsTotal} killed, ` +
              `spec-fidelity ${Math.round(score.specFidelity * 100)}%)`
          : `  ${item.unit} [${mode}]: ${score.bugCaught ? 'CAUGHT' : 'missed'} ` +
              `(${score.bugCatchingTests.length}/${score.totalTests} bug-catching, ` +
              `spec-fidelity ${Math.round(score.specFidelity * 100)}%)`,
      );
    }
  }

  const activeModes = Object.keys(scoresByMode) as GenerationMode[];
  const summaries = activeModes.map((m) => summarizeMode(m, scoresByMode[m] ?? []));
  const markdown = renderLeaderboard({ corpus: opts.corpus, summaries, scoresByMode });

  await mkdir(opts.out, { recursive: true });
  await writeFile(join(opts.out, `${opts.corpus}-leaderboard.md`), markdown, 'utf8');
  await writeFile(
    join(opts.out, `${opts.corpus}-results.json`),
    JSON.stringify({ corpus: opts.corpus, provenance, summaries, scoresByMode }, null, 2),
    'utf8',
  );

  console.log(`\n${markdown}\n`);
  console.log(
    `Provider: ${provenance.provider}` +
      (provenance.model ? ` (model ${provenance.model})` : '') +
      (provenance.mutationEngine ? `, mutation engine ${provenance.mutationEngine}` : ''),
  );
  console.log(`Results written to ${opts.out}/`);
  return { markdown, scoresByMode };
}

/** Generate a unit item's suite for a mode (façade + spec for spec-only modes, buggy source for baseline). */
async function generateUnitTest(
  generator: TestGenerator,
  item: UnitCorpusItem,
  mode: GenerationMode,
): Promise<{ facade: string; testCode: string } | undefined> {
  const facade = generateFacade(item.buggyPath);
  try {
    const gen = await generator.generate(
      mode === 'baseline'
        ? { unit: item.unit, mode, implementationSource: readFileSync(item.buggyPath, 'utf8') }
        : { unit: item.unit, mode, specText: item.specText, facade },
    );
    return { facade, testCode: gen.testCode };
  } catch (err) {
    console.error(`  generation failed for ${item.unit} [${mode}]: ${errMessage(err)}`);
    return undefined;
  }
}

async function scoreUnit(
  generator: TestGenerator,
  item: UnitCorpusItem,
  mode: GenerationMode,
  reproduce: number,
): Promise<ItemScore> {
  const generated = await generateUnitTest(generator, item, mode);
  if (!generated) return scoreItem(item.unit, mode, []);
  const { testCode } = generated;

  const buggyRuns: TestRunResult[] = [];
  for (let i = 0; i < reproduce; i++) {
    buggyRuns.push(await runGeneratedTest({ testCode, subjectPath: item.buggyPath }));
  }
  const correctRun = await runGeneratedTest({ testCode, subjectPath: item.correctPath });
  return scoreItem(item.unit, mode, buildCases(buggyRuns, correctRun));
}

/**
 * The classifier-precision benchmark. For each unit item x mode, generate the
 * suite, run it against both implementations, mechanically triage the buggy
 * runs, then run the real stage-2 classifier over every candidate-bug finding
 * and check its verdict against the corpus's ground truth. e2e items are
 * skipped (mechanical triage's finding pipeline is unit-only here).
 */
async function runClassifierPrecisionBenchmark(
  opts: BenchmarkOptions,
  generator: TestGenerator,
  classifierArg: Classifier | undefined,
): Promise<{
  markdown: string;
  scoresByMode: Record<string, ItemScore[]>;
  classifierPrecision: ClassifierPrecisionSummary[];
}> {
  const classifier = classifierArg ?? new ProviderClassifier(asCompleter(generator));
  const all = loadCorpus(opts.corpus).filter((i): i is UnitCorpusItem => !isE2EItem(i));
  const items = opts.only ? all.filter((i) => opts.only!.includes(i.name)) : all;
  const reproduce = opts.reproduce ?? 3;
  const gateConfidence = opts.gateConfidence ?? DEFAULT_GATE_CONFIDENCE;
  const scoresByMode: Record<string, ClassifierPrecisionScore[]> = Object.fromEntries(
    MODES.map((m) => [m, []]),
  );

  console.log(`Running classifier-precision benchmark "${opts.corpus}" — ${items.length} items`);

  for (const item of items) {
    for (const mode of MODES) {
      const generated = await generateUnitTest(generator, item, mode);
      if (!generated) continue;
      const { facade, testCode } = generated;

      const buggyRuns: TestRunResult[] = [];
      for (let i = 0; i < reproduce; i++) {
        buggyRuns.push(await runGeneratedTest({ testCode, subjectPath: item.buggyPath }));
      }
      const correctRun = await runGeneratedTest({ testCode, subjectPath: item.correctPath });

      const score = await scoreClassifierPrecision({
        classifier,
        unit: item.unit,
        mode,
        specText: item.specText,
        facade,
        testCode,
        buggyRuns,
        correctRun,
        gateConfidence,
      });
      scoresByMode[mode]!.push(score);
      console.log(
        `  ${item.unit} [${mode}]: ${score.violationsLabeledCorrectly}/${score.groundTruthViolations} ` +
          `violations labeled correctly, ${score.wrongTestsFalseBlocked}/${score.groundTruthWrongTests} ` +
          `wrong tests would false-block`,
      );
    }
  }

  const summaries = MODES.map((m) => summarizeClassifierPrecision(m, scoresByMode[m] ?? []));
  const markdown = renderClassifierPrecisionReport({ corpus: opts.corpus, summaries });

  await mkdir(opts.out, { recursive: true });
  await writeFile(join(opts.out, `${opts.corpus}-classifier-precision.md`), markdown, 'utf8');
  await writeFile(
    join(opts.out, `${opts.corpus}-classifier-precision.json`),
    JSON.stringify({ corpus: opts.corpus, summaries, scoresByMode }, null, 2),
    'utf8',
  );

  console.log(`\n${markdown}\n`);
  console.log(`Results written to ${opts.out}/`);
  return { markdown, scoresByMode: {}, classifierPrecision: summaries };
}

/** Widen a TestGenerator to the raw model-call seam, for reuse as a classifier. */
function asCompleter(generator: TestGenerator): Completer {
  if (typeof (generator as Partial<Completer>).complete === 'function') {
    return generator as TestGenerator & Completer;
  }
  throw new Error(
    'the injected generator does not implement complete() (Completer); pass a classifier ' +
      'explicitly (the third runBenchmark argument) when using --classify with a fixture generator',
  );
}

async function scoreE2E(
  generator: TestGenerator,
  item: E2ECorpusItem,
  reproduce: number,
): Promise<ItemScore> {
  const facade = `${TARGET_HANDLE_SIGNATURE}\n\n## HTTP contract\n${renderContract(item.buggyApp)}`;
  let testCode: string;
  try {
    const gen = await generator.generate({
      unit: item.unit,
      mode: 'e2e-http',
      specText: item.specText,
      facade,
    });
    testCode = gen.testCode;
  } catch (err) {
    console.error(`  generation failed for ${item.unit} [e2e-http]: ${errMessage(err)}`);
    return scoreItem(item.unit, 'e2e-http', []);
  }

  // Boot the buggy app for reproduction runs; the correct app once, for fidelity.
  const buggyRuns = await runGeneratedE2ETest({ testCode, target: item.buggyApp, reproduce });
  const correctRuns = await runGeneratedE2ETest({
    testCode,
    target: item.correctApp,
    reproduce: 1,
  });
  return scoreItem(item.unit, 'e2e-http', buildCases(buggyRuns, correctRuns[0]!));
}

/**
 * Mutation scoring: generate the mode's suite ONCE from the correct source
 * (façade is signatures only — barrier holds), establish which tests pass on
 * correct (the kill baseline + spec-fidelity), then run that suite against each
 * mutant. A mutant is KILLED when a test that passes on correct fails on it.
 * mutationScore = killed / total.
 */
async function scoreMutation(
  generator: TestGenerator,
  item: UnitCorpusItem,
  mode: GenerationMode,
  engine: MutationEngine,
  maxMutants?: number,
): Promise<ItemScore> {
  const facade = generateFacade(item.correctPath);
  const correctSource = readFileSync(item.correctPath, 'utf8');

  let testCode: string;
  try {
    const gen = await generator.generate(
      mode === 'baseline'
        ? { unit: item.unit, mode, implementationSource: correctSource }
        : { unit: item.unit, mode, specText: item.specText, facade },
    );
    testCode = gen.testCode;
  } catch (err) {
    console.error(`  generation failed for ${item.unit} [${mode}]: ${errMessage(err)}`);
    return { ...scoreItem(item.unit, mode, []), mutantsTotal: 0, mutantsKilled: 0, mutationScore: 0 };
  }

  const correctRun = await runGeneratedTest({ testCode, subjectPath: item.correctPath });
  const passOnCorrect = new Set(
    correctRun.cases.filter((c) => c.status === 'passed').map((c) => c.name),
  );
  const totalTests = correctRun.cases.length;
  const specFidelity = totalTests === 0 ? 0 : passOnCorrect.size / totalTests;

  let mutants = await engine.mutate({ filePath: item.correctPath, source: correctSource });
  if (maxMutants !== undefined && mutants.length > maxMutants) {
    console.log(`    capping ${mutants.length} mutants to ${maxMutants} (dropped ${mutants.length - maxMutants})`);
    mutants = mutants.slice(0, maxMutants);
  }

  const mutantDir = join(findProjectRoot(), '.tmp-testbotpro', 'mutants');
  await mkdir(mutantDir, { recursive: true });
  let killed = 0;
  for (const m of mutants) {
    const mutantPath = join(mutantDir, `${randomUUID()}.ts`);
    await writeFile(mutantPath, m.mutatedSource, 'utf8');
    try {
      const run = await runGeneratedTest({ testCode, subjectPath: mutantPath });
      const isKilled = run.cases.some((c) => passOnCorrect.has(c.name) && c.status === 'failed');
      if (isKilled) killed++;
    } finally {
      await rm(mutantPath, { force: true });
    }
  }

  return {
    unit: item.unit,
    mode,
    totalTests,
    bugCatchingTests: [],
    bugCaught: killed > 0,
    specFidelity: round3(specFidelity),
    mutantsTotal: mutants.length,
    mutantsKilled: killed,
    mutationScore: mutants.length === 0 ? 0 : round3(killed / mutants.length),
  };
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** Combine reproduction runs (buggy) + a single correct run into per-case statuses. */
function buildCases(buggyRuns: TestRunResult[], correctRun: TestRunResult): CaseStatus[] {
  const names = new Set<string>();
  for (const r of buggyRuns) for (const c of r.cases) names.add(c.name);
  for (const c of correctRun.cases) names.add(c.name);

  return [...names].map((name) => {
    const stableFail =
      buggyRuns.length > 0 &&
      buggyRuns.every((r) => r.cases.find((c) => c.name === name)?.status === 'failed');
    const correctCase = correctRun.cases.find((c) => c.name === name);
    return {
      name,
      buggy: stableFail ? 'failed' : 'passed',
      // A test missing from the correct run (e.g. file errored) is treated as not
      // passing, which lowers spec-fidelity — conservative on purpose.
      correct: correctCase?.status === 'passed' ? 'passed' : 'failed',
    };
  });
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
