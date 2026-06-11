import type { GenerationMode, TestGenerator } from '../generate/types.js';
import { runGenerate } from './generate.js';
import { runJudge } from './judge.js';
import { runPlan } from './plan.js';
import type { JudgeResult, TargetInput } from './types.js';

export interface PipelineOptions {
  targets: TargetInput[];
  work: string;
  modes?: GenerationMode[];
  reproduce?: number;
  confidenceCap?: number;
}

/**
 * Convenience for CI / headless: plan -> generate(provider) -> judge in one shot.
 * The in-agent flow runs `plan` and `judge` separately, with a clean subagent
 * doing the generation step in between (no key).
 */
export async function runPipeline(
  opts: PipelineOptions,
  provider?: TestGenerator,
): Promise<JudgeResult> {
  await runPlan({ targets: opts.targets, work: opts.work, modes: opts.modes });
  await runGenerate({ work: opts.work }, provider);
  return runJudge({ work: opts.work, reproduce: opts.reproduce, confidenceCap: opts.confidenceCap });
}
