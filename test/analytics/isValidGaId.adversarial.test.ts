import { describe, it, expect } from 'vitest';
import { isValidGaId } from '../../scripts/site/analyticsInject.mjs';

describe('isValidGaId (adversarial)', () => {
  it('accepts a plausible GA4 id', () => {
    expect(isValidGaId('G-ABC123')).toBe(true);
  });

  it('rejects the empty string', () => {
    expect(isValidGaId('')).toBe(false);
  });

  it('rejects a string longer than 40 characters (41 chars)', () => {
    const id = 'a'.repeat(41);
    expect(id.length).toBe(41);
    expect(isValidGaId(id)).toBe(false);
  });

  it('accepts a 40-character all-valid string', () => {
    const id = 'a'.repeat(40);
    expect(id.length).toBe(40);
    expect(isValidGaId(id)).toBe(true);
  });

  it('accepts the full allowed character class', () => {
    expect(
      isValidGaId('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef0123_-'),
    ).toBe(true);
  });

  it('rejects ids containing a disallowed character', () => {
    const bad = [
      'G ABC123', // space
      'G.ABC123', // dot
      'G:ABC123', // colon
      'G/ABC123', // slash
      'G"ABC123', // double quote
      'G<ABC123', // less-than
      'G>ABC123', // greater-than
    ];
    for (const id of bad) {
      expect(isValidGaId(id)).toBe(false);
    }
  });

  it('returns a boolean and does not throw for string inputs', () => {
    for (const id of ['', 'G-ABC123', 'a'.repeat(41), 'bad char']) {
      const result = isValidGaId(id);
      expect(typeof result).toBe('boolean');
    }
  });
});
