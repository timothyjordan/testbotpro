import { pathToFileURL } from 'node:url';
import type { JudgeUnitResult } from '../pipeline/types.js';

const RULE_ID = 'spec-violation';

/**
 * Render bug findings (stage-1 candidate-bugs and stage-2 confirmed
 * spec-violations) as SARIF 2.1.0 so GitHub code scanning (and other SARIF
 * consumers) can surface them inline on a PR. Each result is located at the
 * implementation file the failing spec-derived test exercises.
 */
export function renderSarif(units: JudgeUnitResult[]): unknown {
  const results = [];
  for (const u of units) {
    for (const f of u.findings.filter(
      (x) => x.classification === 'candidate-bug' || x.classification === 'spec-violation',
    )) {
      results.push({
        ruleId: RULE_ID,
        level: f.confidence >= 0.8 ? 'error' : 'warning',
        message: {
          text:
            `${f.unit}: "${f.testName}" fails against the implementation ` +
            `(confidence ${f.confidence.toFixed(2)}, reproduced ${f.failedRuns}/${f.totalRuns}).` +
            (f.classifier?.rationale ? `\n\n${f.classifier.rationale}` : '') +
            (f.failureMessage ? `\n\n${f.failureMessage}` : ''),
        },
        locations: [
          { physicalLocation: { artifactLocation: { uri: pathToFileURL(u.impl).href } } },
        ],
        properties: {
          confidence: f.confidence,
          classification: f.classification,
          reproduced: `${f.failedRuns}/${f.totalRuns}`,
          unsupportedLiterals: f.specFidelity.unsupportedLiterals,
          ...(f.classifier?.violatedClaimId ? { violatedClaimId: f.classifier.violatedClaimId } : {}),
        },
      });
    }
  }

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'testbotpro',
            informationUri: 'https://github.com/timothyjordan/testbotpro',
            rules: [
              {
                id: RULE_ID,
                shortDescription: {
                  text: 'A spec-derived test fails against the implementation.',
                },
              },
            ],
          },
        },
        results,
      },
    ],
  };
}
