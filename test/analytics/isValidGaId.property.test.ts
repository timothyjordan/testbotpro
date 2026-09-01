import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { isValidGaId } from '../../scripts/site/analyticsInject.mjs';

const ALLOWED =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
const allowedChar = fc.constantFrom(...ALLOWED.split(''));

// A non-empty string, length 1..40, composed only of allowed characters.
const validId = fc
  .array(allowedChar, { minLength: 1, maxLength: 40 })
  .map((chars) => chars.join(''));

describe('isValidGaId (property)', () => {
  it('accepts any string of allowed chars with length 1..40', () => {
    fc.assert(
      fc.property(validId, (id) => {
        expect(id.length).toBeGreaterThanOrEqual(1);
        expect(id.length).toBeLessThanOrEqual(40);
        expect(isValidGaId(id)).toBe(true);
      }),
    );
  });

  it('rejects a valid id once a disallowed char is inserted (keeping length <= 40)', () => {
    const disallowedChar = fc.constantFrom(' ', '.', ':', '/', '"', '<', '>');
    fc.assert(
      fc.property(
        fc
          .array(allowedChar, { minLength: 0, maxLength: 39 })
          .map((chars) => chars.join('')),
        disallowedChar,
        (base, bad) => {
          const id = base + bad;
          expect(id.length).toBeLessThanOrEqual(40);
          expect(isValidGaId(id)).toBe(false);
        },
      ),
    );
  });

  it('rejects the empty string', () => {
    expect(isValidGaId('')).toBe(false);
  });

  it('rejects any all-allowed string of length 41 or more', () => {
    fc.assert(
      fc.property(
        fc
          .array(allowedChar, { minLength: 41, maxLength: 80 })
          .map((chars) => chars.join('')),
        (id) => {
          expect(id.length).toBeGreaterThanOrEqual(41);
          expect(isValidGaId(id)).toBe(false);
        },
      ),
    );
  });

  it('always returns a boolean for string inputs', () => {
    fc.assert(
      fc.property(fc.string(), (id) => {
        expect(typeof isValidGaId(id)).toBe('boolean');
      }),
    );
  });
});
