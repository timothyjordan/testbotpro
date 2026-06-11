import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Completer } from '../generate/providers/types.js';
import {
  type Classifier,
  type ClassifyOutcome,
  type ClassifyRequestFile,
  classifierVerdictSchema,
} from './types.js';

const PROMPT_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'prompts',
  'classify-finding.md',
);

let cachedPrompt: string | undefined;

/** The static classifier system prompt (cached in-process; safe to prompt-cache). */
export function loadClassifyPrompt(): string {
  cachedPrompt ??= readFileSync(PROMPT_PATH, 'utf8').trim();
  return cachedPrompt;
}

/** The per-finding (volatile) user content — everything spec-side, never the impl. */
export function buildClassifyUserContent(req: ClassifyRequestFile): string {
  const claims = req.claims
    .map((c) => `- [${c.id}] (${c.kind}, source ${c.source}, authority ${c.authority}) ${c.text}`)
    .join('\n');
  return (
    `findingId: ${req.findingId}\n` +
    `Unit: ${req.unit} · mode: ${req.mode} · test: ${req.testName}\n` +
    `Reproduction: failed ${req.reproduction.failedRuns}/${req.reproduction.totalRuns} runs\n` +
    (req.specFidelity.unsupportedLiterals.length > 0
      ? `Spec-fidelity lint: asserts ${req.specFidelity.unsupportedLiterals.join(', ')} not found in the spec\n`
      : '') +
    `\n## Spec claims\n${claims}\n` +
    `\n## Spec (full text)\n${req.specText}\n` +
    `\n## Façade (public declarations)\n\`\`\`ts\n${req.facade}\n\`\`\`\n` +
    `\n## Generated test\n\`\`\`ts\n${req.testCode}\n\`\`\`\n` +
    `\n## Failure message\n\`\`\`\n${req.failureMessage ?? '(none captured)'}\n\`\`\`\n` +
    `\nReturn the verdict JSON now.`
  );
}

/**
 * Parse + validate a model response into a verdict. Tolerates fences and
 * surrounding prose (first '{' to last '}'), then enforces the zod schema plus
 * referential checks the schema cannot express: the findingId must echo the
 * request's and violatedClaimId must name a provided claim (or null).
 */
export function parseVerdict(raw: string, req: ClassifyRequestFile): ClassifyOutcome {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end <= start) {
    return { status: 'invalid', reason: 'no JSON object found in the response' };
  }

  let data: unknown;
  try {
    data = JSON.parse(raw.slice(start, end + 1));
  } catch (err) {
    return { status: 'invalid', reason: `JSON parse failed: ${(err as Error).message}` };
  }

  const parsed = classifierVerdictSchema.safeParse(data);
  if (!parsed.success) {
    return { status: 'invalid', reason: `schema validation failed: ${parsed.error.message}` };
  }

  const verdict = parsed.data;
  if (verdict.findingId !== req.findingId) {
    return {
      status: 'invalid',
      reason: `findingId "${verdict.findingId}" does not match the request ("${req.findingId}")`,
    };
  }
  if (
    verdict.violatedClaimId !== null &&
    !req.claims.some((c) => c.id === verdict.violatedClaimId)
  ) {
    return {
      status: 'invalid',
      reason: `violatedClaimId "${verdict.violatedClaimId}" is not one of the provided claim ids`,
    };
  }

  return { status: 'ok', verdict };
}

/**
 * Stage-2 classifier over any provider's raw model-call seam. One retry with
 * the validation error appended; after that the outcome is `invalid` and the
 * finding keeps its mechanical classification with capped confidence.
 */
export class ProviderClassifier implements Classifier {
  constructor(private readonly completer: Completer) {}

  async classify(req: ClassifyRequestFile): Promise<ClassifyOutcome> {
    const system = loadClassifyPrompt();
    const user = buildClassifyUserContent(req);

    const first = parseVerdict(await this.completer.complete(system, user), req);
    if (first.status === 'ok') return first;

    const retryUser =
      `${user}\n\nYour previous output was invalid: ${first.reason}\n` +
      `Return ONLY the corrected JSON object.`;
    return parseVerdict(await this.completer.complete(system, retryUser), req);
  }
}
