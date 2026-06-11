import { parseVerdict } from './provider.js';
import type { Classifier, ClassifyOutcome, ClassifyRequestFile } from './types.js';

/**
 * Canned classifier for offline tests, keyed by findingId. Fixtures are RAW
 * model-output strings run through the same parseVerdict as the real provider,
 * so a garbage fixture exercises the invalid path exactly like a real model
 * producing garbage would.
 */
export class FixtureClassifier implements Classifier {
  constructor(private readonly fixtures: Record<string, string>) {}

  async classify(req: ClassifyRequestFile): Promise<ClassifyOutcome> {
    const raw = this.fixtures[req.findingId];
    if (raw === undefined) {
      return { status: 'invalid', reason: `no fixture for findingId "${req.findingId}"` };
    }
    return parseVerdict(raw, req);
  }
}
