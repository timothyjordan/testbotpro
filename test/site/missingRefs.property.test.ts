import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { missingRefs } from '../../scripts/site/agentReadableCheck.mjs';

// Property-based tests derived ONLY from the spec + facade:
//   missingRefs(text, expected) => elements of `expected` NOT a substring of `text`,
//   in original order; [] when all present.

const arbText = fc.string();
const arbExpected = fc.array(fc.string(), { maxLength: 12 });

describe('missingRefs (property)', () => {
  it('every returned element is in expected and is NOT a substring of text', () => {
    fc.assert(
      fc.property(arbText, arbExpected, (text, expected) => {
        const result = missingRefs(text, expected);
        for (const r of result) {
          expect(expected).toContain(r);
          expect(text.includes(r)).toBe(false);
        }
      }),
    );
  });

  it('every expected that IS a substring of text is absent from the result', () => {
    fc.assert(
      fc.property(arbText, arbExpected, (text, expected) => {
        const result = missingRefs(text, expected);
        for (const e of expected) {
          if (text.includes(e)) {
            expect(result).not.toContain(e);
          }
        }
      }),
    );
  });

  it('result preserves the original relative order of expected', () => {
    fc.assert(
      fc.property(arbText, arbExpected, (text, expected) => {
        const result = missingRefs(text, expected);
        // The result must be a subsequence of expected (order preserved).
        let i = 0;
        for (const e of expected) {
          if (i < result.length && result[i] === e) {
            i++;
          }
        }
        expect(i).toBe(result.length);
      }),
    );
  });

  it('result contains exactly the elements of expected that are not substrings (as a multiset, in order)', () => {
    fc.assert(
      fc.property(arbText, arbExpected, (text, expected) => {
        const result = missingRefs(text, expected);
        const oracle = expected.filter((e) => !text.includes(e));
        expect(result).toEqual(oracle);
      }),
    );
  });

  it('concatenating all of expected into text yields [] (all present)', () => {
    fc.assert(
      fc.property(arbExpected, (expected) => {
        const text = expected.join('');
        expect(missingRefs(text, expected)).toEqual([]);
      }),
    );
  });

  it('empty expected always yields []', () => {
    fc.assert(
      fc.property(arbText, (text) => {
        expect(missingRefs(text, [])).toEqual([]);
      }),
    );
  });

  it('does not throw and returns an array for any string inputs', () => {
    fc.assert(
      fc.property(arbText, arbExpected, (text, expected) => {
        const result = missingRefs(text, expected);
        expect(Array.isArray(result)).toBe(true);
      }),
    );
  });
});
