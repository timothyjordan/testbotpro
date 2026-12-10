import type { Classifier } from '../classify/types.js';
import type { GenerationMode, TestGenerator } from '../generate/types.js';
import { runClassify } from './classify.js';
import { runGenerate } from './generate.js';
import { runJudge } from './judge.js';
import { runPlan } from './plan.js';
import { runReport } from './report.js';
import type { JudgeResult, TargetInput } from './types.js';

export interface PipelineOptions {
  targets: TargetInput[];
  work: string;
  modes?: GenerationMode[];
  reproduce?: number;
  confidenceCap?: number;
  gateConfidence?: number;
}

/**
 * Convenience for CI / headless: plan -> generate(provider) -> judge — and when
 * a classifier is supplied, -> classify -> report — in one shot. The in-agent
 * flow runs the steps separately, with a clean subagent doing generation and
 * the host agent filling classifications (no key on either).
 */
export async function runPipeline(
  opts: PipelineOptions,
  provider?: TestGenerator,
  classifier?: Classifier,
): Promise<JudgeResult> {
  await runPlan({ targets: opts.targets, work: opts.work, modes: opts.modes });
  await runGenerate({ work: opts.work }, provider);
  const judged = await runJudge({
    work: opts.work,
    reproduce: opts.reproduce,
    confidenceCap: opts.confidenceCap,
  });
  if (!classifier) return judged;
  await runClassify(opts.work, classifier);
  return runReport({ work: opts.work, gateConfidence: opts.gateConfidence });
}
