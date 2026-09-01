import { describe, it, expect } from 'vitest';
import { analyticsDisabled } from '../../src/telemetry.js';

// Black-box adversarial tests derived from the spec + facade ONLY.
// Contract: analyticsDisabled(env) returns true if any of
// TESTBOTPRO_NO_ANALYTICS / DO_NOT_TRACK / CI is a "truthy flag":
// present and, after trim + lower-case, not one of "", "0", "false", "off", "no".
// Otherwise false. Reads only the passed env object.

const KEYS = ['TESTBOTPRO_NO_ANALYTICS', 'DO_NOT_TRACK', 'CI'] as const;

describe('analyticsDisabled (adversarial)', () => {
  it('returns a boolean and does not throw for an empty env', () => {
    let result: unknown;
    expect(() => {
      result = analyticsDisabled({});
    }).not.toThrow();
    expect(typeof result).toBe('boolean');
  });

  it('empty env yields false', () => {
    expect(analyticsDisabled({})).toBe(false);
  });

  it('acceptance: DO_NOT_TRACK=1 alone yields true', () => {
    expect(analyticsDisabled({ DO_NOT_TRACK: '1' })).toBe(true);
  });

  it('acceptance: CI=true alone yields true', () => {
    expect(analyticsDisabled({ CI: 'true' })).toBe(true);
  });

  describe('each key alone with a truthy flag yields true', () => {
    for (const key of KEYS) {
      it(`${key}='1' -> true`, () => {
        expect(analyticsDisabled({ [key]: '1' })).toBe(true);
      });
      it(`${key}='true' -> true`, () => {
        expect(analyticsDisabled({ [key]: 'true' })).toBe(true);
      });
      it(`${key}='yes' -> true`, () => {
        expect(analyticsDisabled({ [key]: 'yes' })).toBe(true);
      });
      it(`${key}='x' (arbitrary non-falsy) -> true`, () => {
        expect(analyticsDisabled({ [key]: 'x' })).toBe(true);
      });
    }
  });

  describe('each key alone with a falsy value yields false', () => {
    const falsy = ['', '0', 'false', 'off', 'no'];
    for (const key of KEYS) {
      for (const value of falsy) {
        it(`${key}=${JSON.stringify(value)} -> false`, () => {
          expect(analyticsDisabled({ [key]: value })).toBe(false);
        });
      }
    }
  });

  describe('falsy values are matched case-insensitively and after trimming', () => {
    it("CI='FALSE' -> false", () => {
      expect(analyticsDisabled({ CI: 'FALSE' })).toBe(false);
    });
    it("CI=' Off ' -> false", () => {
      expect(analyticsDisabled({ CI: ' Off ' })).toBe(false);
    });
    it("DO_NOT_TRACK=' 0 ' -> false", () => {
      expect(analyticsDisabled({ DO_NOT_TRACK: ' 0 ' })).toBe(false);
    });
    it("TESTBOTPRO_NO_ANALYTICS='No' -> false", () => {
      expect(analyticsDisabled({ TESTBOTPRO_NO_ANALYTICS: 'No' })).toBe(false);
    });
  });

  describe('mixed values: any single truthy flag wins', () => {
    it('one falsy + one truthy -> true', () => {
      expect(
        analyticsDisabled({ CI: 'false', DO_NOT_TRACK: '1' }),
      ).toBe(true);
    });

    it('all three set, only CI truthy -> true', () => {
      expect(
        analyticsDisabled({
          TESTBOTPRO_NO_ANALYTICS: '0',
          DO_NOT_TRACK: 'off',
          CI: 'true',
        }),
      ).toBe(true);
    });

    it('all three set and all falsy -> false', () => {
      expect(
        analyticsDisabled({
          TESTBOTPRO_NO_ANALYTICS: '0',
          DO_NOT_TRACK: 'false',
          CI: 'off',
        }),
      ).toBe(false);
    });
  });

  describe('unrelated keys never disable analytics', () => {
    it('a truthy value on an unrelated key -> false', () => {
      expect(
        analyticsDisabled({ ANALYTICS: '1', DEBUG: 'true', PATH: '/usr/bin' }),
      ).toBe(false);
    });
  });

  it('reads only the passed env, not process.env (empty object stays false)', () => {
    // Pass an explicit empty env; regardless of the ambient process.env,
    // the result must be governed solely by the argument.
    expect(analyticsDisabled({})).toBe(false);
  });
});
