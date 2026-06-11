import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { resolveProvider } from '../generate/providers/resolve.js';
import type { GenerationMode, TestGenerator } from '../generate/types.js';
import { generateFacade } from '../sandbox/facade.js';
import { runGeneratedTest, type TestRunResult } from '../sandbox/execute.js';
import { loadCorpus, type CorpusItem } from './corpus.js';
import { renderLeaderboard } from './leaderboard.js';
import { scoreItem, summarizeMode, type CaseStatus, type ItemScore } from './score.js';

export interface BenchmarkOptions {
  corpus: string;
  out: string;
  /** Reproduction runs against the buggy impl (kills flaky failures). Default 3. */
  reproduce?: number;
  /** Restrict to these corpus item names (by directory). Default: all. */
  only?: string[];
}

const MODES: GenerationMode[] = ['adversarial', 'property', 'baseline'];

/*
 * Classifier-precision benchmark (designed, key-gated, not yet implemented):
 * the corpus gives ground truth for free. A finding whose test fails on the
 * buggy impl AND passes on the correct one is a true spec-violation; one that
 * fails on both encodes a wrong test. Run the stage-2 classifier over the
 * candidate-bug findings from the buggy runs and score precision = fraction of
 * ground-truth violations labeled `spec-violation`, plus the false-block rate
 * (wrong-test findings the composed confidence would let gate). Needs a real
 * provider key, so it ships as a separate `--classify` benchmark flag rather
 * than blocking the offline matrix.
 */

/**
 * The thesis demo. For each corpus item and each mode, generate tests, run them
 * against the buggy impl (N times for reproduction) and the correct impl (for
 * spec-fidelity), score, and render a leaderboard.
 *
 * The generator only ever sees the spec + façade (adversarial) or the buggy
 * source (baseline) — never the correct implementation. The eval enforces the
 * same black-box barrier as the product: no eval-peeking.
 */
export async function runBenchmark(
  opts: BenchmarkOptions,
  generator: TestGenerator = resolveProvider(),
): Promise<{ markdown: string; scoresByMode: Record<string, ItemScore[]> }> {
  const all = loadCorpus(opts.corpus);
  const items = opts.only ? all.filter((i) => opts.only!.includes(i.name)) : all;
  const reproduce = opts.reproduce ?? 3;
  const scoresByMode: Record<GenerationMode, ItemScore[]> = {
    adversarial: [],
    property: [],
    baseline: [],
  };

  console.log(`Running benchmark "${opts.corpus}" — ${items.length} items × ${MODES.length} modes`);

  for (const item of items) {
    const facade = generateFacade(item.buggyPath);
    const buggySource = readFileSync(item.buggyPath, 'utf8');

    for (const mode of MODES) {
      const score = await scoreOne(generator, item, mode, facade, buggySource, reproduce);
      scoresByMode[mode].push(score);
      console.log(
        `  ${item.unit} [${mode}]: ${score.bugCaught ? 'CAUGHT' : 'missed'} ` +
          `(${score.bugCatchingTests.length}/${score.totalTests} bug-catching, ` +
          `spec-fidelity ${Math.round(score.specFidelity * 100)}%)`,
      );
    }
  }

  const summaries = MODES.map((m) => summarizeMode(m, scoresByMode[m]));
  const markdown = renderLeaderboard({ corpus: opts.corpus, summaries, scoresByMode });

  await mkdir(opts.out, { recursive: true });
  await writeFile(join(opts.out, `${opts.corpus}-leaderboard.md`), markdown, 'utf8');
  await writeFile(
    join(opts.out, `${opts.corpus}-results.json`),
    JSON.stringify({ corpus: opts.corpus, summaries, scoresByMode }, null, 2),
    'utf8',
  );

  console.log(`\n${markdown}\n`);
  console.log(`Results written to ${opts.out}/`);
  return { markdown, scoresByMode };
}

async function scoreOne(
  generator: TestGenerator,
  item: CorpusItem,
  mode: GenerationMode,
  facade: string,
  buggySource: string,
  reproduce: number,
): Promise<ItemScore> {
  let testCode: string;
  try {
    const gen = await generator.generate(
      mode === 'baseline'
        ? { unit: item.unit, mode, implementationSource: buggySource }
        : { unit: item.unit, mode, specText: item.specText, facade },
    );
    testCode = gen.testCode;
  } catch (err) {
    console.error(`  generation failed for ${item.unit} [${mode}]: ${errMessage(err)}`);
    return scoreItem(item.unit, mode, []);
  }

  const buggyRuns: TestRunResult[] = [];
  for (let i = 0; i < reproduce; i++) {
    buggyRuns.push(await runGeneratedTest({ testCode, subjectPath: item.buggyPath }));
  }
  const correctRun = await runGeneratedTest({ testCode, subjectPath: item.correctPath });

  return scoreItem(item.unit, mode, buildCases(buggyRuns, correctRun));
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
