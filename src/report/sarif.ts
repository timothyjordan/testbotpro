import { pathToFileURL } from 'node:url';
import type { JudgeUnitResult } from '../pipeline/types.js';
import type { Classification } from '../triage/types.js';

const BUG_RULE_ID = 'spec-violation';

const SARIF_RULES = [
  {
    id: BUG_RULE_ID,
    shortDescription: {
      text: 'A spec-derived test fails against the implementation.',
    },
  },
  {
    id: 'spec-ambiguity',
    shortDescription: {
      text: 'The specification is ambiguous for this test case.',
    },
  },
  {
    id: 'flaky',
    shortDescription: {
      text: 'A spec-derived test failed non-deterministically across reproduction runs.',
    },
  },
  {
    id: 'test-wrong',
    shortDescription: {
      text: 'A generated test failed due to an invalid assertion rather than an implementation bug.',
    },
  },
  {
    id: 'environment',
    shortDescription: {
      text: 'Test execution failed due to an environment or setup issue.',
    },
  },
];

function isBugClassification(c: Classification): boolean {
  return c === 'candidate-bug' || c === 'spec-violation';
}

/**
 * Render findings as SARIF 2.1.0 so GitHub code scanning (and other SARIF
 * consumers) can surface them inline on a PR. Bug findings (stage-1
 * candidate-bugs and stage-2 confirmed spec-violations) emit as error/warning;
 * non-bug classifications (spec-ambiguity, flaky, test-wrong, environment)
 * emit as non-blocking note results with distinct rule IDs.
 */
export function renderSarif(units: JudgeUnitResult[]): unknown {
  const results = [];
  for (const u of units) {
    for (const f of u.findings) {
      if (f.classification === 'passed') continue;
      const isBug = isBugClassification(f.classification);
      const ruleId = isBug ? BUG_RULE_ID : f.classification;
      const level = isBug ? (f.confidence >= 0.8 ? 'error' : 'warning') : 'note';
      const headline = isBug
        ? `${f.unit}: "${f.testName}" fails against the implementation `
        : `${f.unit}: "${f.testName}" classified as ${f.classification} `;

      results.push({
        ruleId,
        level,
        message: {
          text:
            headline +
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
            rules: SARIF_RULES,
          },
        },
        results,
      },
    ],
  };
}
