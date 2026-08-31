import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { analyticsDisabled } from '../../src/telemetry.js';

// Property-based tests derived from the spec + facade ONLY.
// The three opt-out keys the function reads:
const KEYS = ['TESTBOTPRO_NO_ANALYTICS', 'DO_NOT_TRACK', 'CI'] as const;

// Keys other than the three the function inspects.
const otherKey = fc
  .string()
  .filter((k) => !(KEYS as readonly string[]).includes(k));

describe('analyticsDisabled (property)', () => {
  it('always returns a boolean and never throws', () => {
    fc.assert(
      fc.property(
        fc.dictionary(fc.string(), fc.string()),
        (env) => {
          const result = analyticsDisabled(env as NodeJS.ProcessEnv);
          expect(typeof result).toBe('boolean');
        },
      ),
    );
  });

  it('if none of the three keys are set, the result is false', () => {
    fc.assert(
      fc.property(
        // A dictionary that never contains any of the three watched keys.
        fc.dictionary(otherKey, fc.string()),
        (env) => {
          expect(analyticsDisabled(env as NodeJS.ProcessEnv)).toBe(false);
        },
      ),
    );
  });

  it("setting any one key to '1' makes the result true, regardless of other keys", () => {
    fc.assert(
      fc.property(
        fc.dictionary(fc.string(), fc.string()),
        fc.constantFrom(...KEYS),
        (base, key) => {
          const env = { ...base, [key]: '1' };
          expect(analyticsDisabled(env as NodeJS.ProcessEnv)).toBe(true);
        },
      ),
    );
  });

  it("setting all present watched keys to '0' keeps the result false", () => {
    fc.assert(
      fc.property(
        // Choose a non-empty subset of the watched keys to be present.
        fc
          .subarray([...KEYS], { minLength: 1 })
          .chain((present) =>
            // Also allow arbitrary unrelated keys alongside them.
            fc.dictionary(otherKey, fc.string()).map((extra) => {
              const env: Record<string, string> = { ...extra };
              for (const k of present) env[k] = '0';
              return env;
            }),
          ),
        (env) => {
          expect(analyticsDisabled(env as NodeJS.ProcessEnv)).toBe(false);
        },
      ),
    );
  });
});
