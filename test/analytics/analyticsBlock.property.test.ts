import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { analyticsBlock } from '../../scripts/site/analyticsInject.mjs';

const START = '<!-- analytics:start -->';
const END = '<!-- analytics:end -->';

// Generator for plausible GA4 measurement ids: "G-" followed by 1..39 chars
// drawn from the alphanumeric set typically used by GA4 ids. Kept within the
// documented "G-XXXXXXX" shape and under the length bound implied by the
// isValidGaId rule (ids of length 41 are rejected by the spec).
const validGaId = fc
  .string({ unit: fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('')),
    minLength: 1,
    maxLength: 20,
  })
  .map((s) => `G-${s}`);

describe('analyticsBlock (property)', () => {
  it('for valid gaIds and arbitrary snippets, embeds snippet, gaId, and markers', () => {
    fc.assert(
      fc.property(validGaId, fc.string(), (gaId, snippet) => {
        const out = analyticsBlock(gaId, snippet);
        expect(typeof out).toBe('string');
        expect(out.startsWith(START)).toBe(true);
        expect(out.endsWith(END)).toBe(true);
        expect(out.includes(snippet)).toBe(true);
        expect(out.includes(gaId)).toBe(true);
      }),
    );
  });

  it('for invalid gaIds, returns ""', () => {
    // Strings that do not look like a GA4 id: anything without the "G-" prefix,
    // plus overlong ids.
    const invalidGaId = fc.oneof(
      fc.constant(''),
      fc.constant('bad id'),
      fc.constant('a'.repeat(41)),
      fc.string().filter((s) => !/^[A-Za-z0-9_-]{1,40}$/.test(s)),
      // overlong "G-" ids (length >= 41)
      fc
        .string({ unit: fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('')),
          minLength: 41,
          maxLength: 60,
        })
        .map((s) => `G-${s}`),
    );
    fc.assert(
      fc.property(invalidGaId, fc.string(), (gaId, snippet) => {
        expect(analyticsBlock(gaId, snippet)).toBe('');
      }),
    );
  });

  it('never throws for arbitrary string inputs', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (gaId, snippet) => {
        expect(() => analyticsBlock(gaId, snippet)).not.toThrow();
        expect(typeof analyticsBlock(gaId, snippet)).toBe('string');
      }),
    );
  });
});
