import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { analyticsBlock } from '../../scripts/site/analyticsInject.mjs';

const VALID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'.split('');
const UPPER_ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('');
const VALID_GA_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

const validCharArb = fc.constantFrom(...VALID_CHARS);

const validGaIdArb = fc.oneof(
  fc.array(validCharArb, { minLength: 1, maxLength: 40 }).map((chars) => chars.join('')),
  fc
    .array(fc.constantFrom(...UPPER_ALNUM), { minLength: 1, maxLength: 38 })
    .map((chars) => `G-${chars.join('')}`),
  validCharArb,
  fc.array(validCharArb, { minLength: 40, maxLength: 40 }).map((chars) => chars.join('')),
  fc.constantFrom('G-1234567890', 'UA-12345-1', 'partytown', 'a', '_', '-')
);

const invalidCharArb = fc.oneof(
  fc.constantFrom(
    ' ',
    '\t',
    '\n',
    '\r',
    '\0',
    '.',
    '/',
    '\\',
    '<',
    '>',
    '"',
    "'",
    ';',
    ':',
    '?',
    '&',
    '=',
    '#',
    '%',
    '+',
    '@',
    '!',
    '$',
    '^',
    '*',
    '(',
    ')',
    '[',
    ']',
    '{',
    '}',
    '|',
    '~',
    '`',
    ',',
    'é',
    'Ω',
    '中',
    '🚀'
  ),
  fc
    .integer({ min: 0, max: 0xffff })
    .filter((cp) => cp < 0xd800 || cp > 0xdfff)
    .map((cp) => String.fromCharCode(cp))
    .filter((ch) => !/^[A-Za-z0-9_-]$/.test(ch))
);

const anyStringArb = fc.oneof(
  fc.string({ minLength: 0, maxLength: 80 }),
  fc
    .array(
      fc
        .integer({ min: 0, max: 0x10ffff })
        .filter((cp) => cp < 0xd800 || cp > 0xdfff)
        .map((cp) => String.fromCodePoint(cp)),
      { minLength: 0, maxLength: 60 }
    )
    .map((chars) => chars.join(''))
);

describe('analyticsBlock (property-based)', () => {
  it('never throws and always returns a string for arbitrary string inputs', () => {
    fc.assert(
      fc.property(fc.oneof(validGaIdArb, anyStringArb), (gaId) => {
        let result: unknown;
        expect(() => {
          result = analyticsBlock(gaId);
        }).not.toThrow();
        expect(typeof result).toBe('string');
      }),
      { seed: 42, numRuns: 100 }
    );
  });

  it('is deterministic: repeated calls with the same input return identical output', () => {
    fc.assert(
      fc.property(fc.oneof(validGaIdArb, anyStringArb), (gaId) => {
        expect(analyticsBlock(gaId)).toBe(analyticsBlock(gaId));
      }),
      { seed: 42, numRuns: 100 }
    );
  });

  it('returns empty string for empty input and whitespace-only strings', () => {
    const emptyOrWhitespaceArb = fc.oneof(
      fc.constant(''),
      fc
        .array(fc.constantFrom(' ', '\t', '\n', '\r', '\f', '\v'), { minLength: 1, maxLength: 40 })
        .map((chars) => chars.join(''))
    );

    fc.assert(
      fc.property(emptyOrWhitespaceArb, (gaId) => {
        expect(analyticsBlock(gaId)).toBe('');
      }),
      { seed: 42, numRuns: 100 }
    );
  });

  it('returns empty string when length exceeds 40 even if all characters are valid', () => {
    const overlongValidCharsArb = fc.oneof(
      fc.array(validCharArb, { minLength: 41, maxLength: 41 }).map((chars) => chars.join('')),
      fc.array(validCharArb, { minLength: 41, maxLength: 100 }).map((chars) => chars.join(''))
    );

    fc.assert(
      fc.property(overlongValidCharsArb, (gaId) => {
        expect(analyticsBlock(gaId)).toBe('');
      }),
      { seed: 42, numRuns: 100 }
    );
  });

  it('returns empty string when a valid-length string contains any character outside [A-Za-z0-9_-]', () => {
    const invalidCharInValidLengthArb = fc
      .tuple(
        fc.array(validCharArb, { minLength: 0, maxLength: 19 }).map((chars) => chars.join('')),
        invalidCharArb,
        fc.array(validCharArb, { minLength: 0, maxLength: 19 }).map((chars) => chars.join(''))
      )
      .map(([prefix, bad, suffix]) => `${prefix}${bad}${suffix}`);

    fc.assert(
      fc.property(invalidCharInValidLengthArb, (gaId) => {
        expect(analyticsBlock(gaId)).toBe('');
      }),
      { seed: 42, numRuns: 100 }
    );
  });

  it('returns empty string for any arbitrary string not matching ^[A-Za-z0-9_-]{1,40}$', () => {
    fc.assert(
      fc.property(
        anyStringArb.filter((s) => !VALID_GA_ID_RE.test(s)),
        (gaId) => {
          expect(analyticsBlock(gaId)).toBe('');
        }
      ),
      { seed: 42, numRuns: 100 }
    );
  });

  it('does not trim leading or trailing whitespace around an otherwise valid GA id', () => {
    const paddedValidIdArb = fc
      .tuple(
        fc.array(validCharArb, { minLength: 1, maxLength: 38 }).map((chars) => chars.join('')),
        fc.constantFrom(' ', '\t', '\n', '\r'),
        fc.constantFrom<'prefix' | 'suffix' | 'both'>('prefix', 'suffix', 'both')
      )
      .map(([id, ws, mode]) => {
        if (mode === 'prefix') return `${ws}${id}`;
        if (mode === 'suffix') return `${id}${ws}`;
        return `${ws}${id}${ws}`;
      });

    fc.assert(
      fc.property(paddedValidIdArb, (gaId) => {
        expect(analyticsBlock(gaId)).toBe('');
      }),
      { seed: 42, numRuns: 100 }
    );
  });

  it('accepts length-40 valid ids and rejects length-41 ids formed by appending one valid character', () => {
    const boundaryPairArb = fc.tuple(
      fc.array(validCharArb, { minLength: 40, maxLength: 40 }).map((chars) => chars.join('')),
      validCharArb
    );

    fc.assert(
      fc.property(boundaryPairArb, ([len40, extra]) => {
        expect(analyticsBlock(len40)).not.toBe('');
        expect(analyticsBlock(len40 + extra)).toBe('');
      }),
      { seed: 42, numRuns: 100 }
    );
  });

  it('returns a non-empty string for every valid GA id including boundary lengths 1 and 40', () => {
    fc.assert(
      fc.property(validGaIdArb, (gaId) => {
        expect(analyticsBlock(gaId).length).toBeGreaterThan(0);
      }),
      { seed: 42, numRuns: 100 }
    );
  });

  it('starts with <!-- analytics:start --> and ends with <!-- analytics:end --> for every valid GA id', () => {
    fc.assert(
      fc.property(validGaIdArb, (gaId) => {
        const block = analyticsBlock(gaId);
        expect(block.startsWith('<!-- analytics:start -->')).toBe(true);
        expect(block.endsWith('<!-- analytics:end -->')).toBe(true);
      }),
      { seed: 42, numRuns: 100 }
    );
  });

  it('includes the deferred same-origin script tag <script src="/analytics.js" defer></script> for every valid GA id', () => {
    fc.assert(
      fc.property(validGaIdArb, (gaId) => {
        const block = analyticsBlock(gaId);
        expect(block).toContain('<script src="/analytics.js" defer></script>');
      }),
      { seed: 42, numRuns: 100 }
    );
  });

  it('must not include any inline <script> body for any valid GA id', () => {
    fc.assert(
      fc.property(validGaIdArb, (gaId) => {
        const block = analyticsBlock(gaId);
        const openTags = block.match(/<script\b/gi) ?? [];
        const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
        const elements: Array<{ attrs: string; body: string }> = [];
        let match: RegExpExecArray | null;
        while ((match = scriptRe.exec(block)) !== null) {
          elements.push({ attrs: match[1] ?? '', body: match[2] ?? '' });
        }

        expect(openTags.length).toBeGreaterThan(0);
        expect(elements.length).toBe(openTags.length);
        for (const el of elements) {
          expect(el.attrs).toMatch(/\bsrc\s*=\s*\S+/i);
          expect(el.body).toBe('');
        }
      }),
      { seed: 42, numRuns: 100 }
    );
  });

  it('must not reference partytown (case-insensitive) in the HTML block', () => {
    const idWithPartytownEdgeCasesArb = fc.oneof(
      validGaIdArb,
      fc.constantFrom('partytown', 'PARTYTOWN', 'G-partytown', 'partytown_1')
    );

    fc.assert(
      fc.property(idWithPartytownEdgeCasesArb, (gaId) => {
        expect(analyticsBlock(gaId).toLowerCase()).not.toContain('partytown');
      }),
      { seed: 42, numRuns: 100 }
    );
  });

  it('must not contain any external https:// URLs in the HTML block', () => {
    fc.assert(
      fc.property(validGaIdArb, (gaId) => {
        expect(analyticsBlock(gaId).toLowerCase()).not.toContain('https://');
      }),
      { seed: 42, numRuns: 100 }
    );
  });
});
