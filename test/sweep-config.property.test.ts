import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { resolveSweepConfig } from '../src/study/sweepConfig.js';

// Fixed seed so property runs are reproducible (the protocol demotes flakes and
// wants deterministic re-runs). Localized to this file to avoid leaking config.
const assertProp = (prop: fc.IRawProperty<unknown>): void | Promise<void> =>
  fc.assert(prop, { seed: 0x5eed, numRuns: 200 });

// Spec-derived constants.
const DEFAULTS = {
  packagesFile: 'packages.json',
  outDir: 'results',
  pkgLimit: 1000,
  exportCap: 5,
} as const;

// Arbitrary for arbitrary argv tokens (any string, including '--'-prefixed).
const anyToken = fc.string();
const anyArgv = fc.array(anyToken, { maxLength: 12 });

// A plain value token that does NOT begin with '--' (valid string-flag value).
// We map any string to one guaranteed not to start with '--'.
const plainValue = fc
  .string()
  .map((s) => (s.startsWith('--') ? `x${s}` : s));

describe('resolveSweepConfig (property)', () => {
  // (1) Totality + shape + field types for ANY argv.
  it('never throws, returns all four keys, with correct field types', () => {
    assertProp(
      fc.property(anyArgv, (argv) => {
        const cfg = resolveSweepConfig(argv);
        expect(cfg).toBeDefined();
        expect(Object.prototype.hasOwnProperty.call(cfg, 'packagesFile')).toBe(true);
        expect(Object.prototype.hasOwnProperty.call(cfg, 'outDir')).toBe(true);
        expect(Object.prototype.hasOwnProperty.call(cfg, 'pkgLimit')).toBe(true);
        expect(Object.prototype.hasOwnProperty.call(cfg, 'exportCap')).toBe(true);
        expect(typeof cfg.packagesFile).toBe('string');
        expect(typeof cfg.outDir).toBe('string');
        expect(typeof cfg.pkgLimit).toBe('number');
        expect(typeof cfg.exportCap).toBe('number');
      }),
    );
  });

  // (2) Purity: input argv is not mutated.
  it('does not mutate the input argv', () => {
    assertProp(
      fc.property(anyArgv, (argv) => {
        const before = JSON.parse(JSON.stringify(argv));
        resolveSweepConfig(argv);
        expect(argv).toEqual(before);
      }),
    );
  });

  // (3) Round-trip for string flags: --packages / --out set the field to the value token.
  it('round-trips --packages and --out with a plain value token', () => {
    assertProp(
      fc.property(plainValue, (p) => {
        expect(resolveSweepConfig(['--packages', p]).packagesFile).toBe(p);
        expect(resolveSweepConfig(['--out', p]).outDir).toBe(p);
      }),
    );
  });

  // (4) Round-trip for numeric flags: --limit / --exports set the field to the number.
  it('round-trips --limit and --exports with an integer value token', () => {
    assertProp(
      fc.property(fc.integer(), (n) => {
        expect(resolveSweepConfig(['--limit', String(n)]).pkgLimit === n).toBe(true);
        expect(resolveSweepConfig(['--exports', String(n)]).exportCap === n).toBe(true);
      }),
    );
  });

  // (4b) Round-trip for finite floating-point numeric values.
  it('round-trips --limit and --exports with a finite float value token', () => {
    assertProp(
      fc.property(
        fc.double({ noNaN: true, noDefaultInfinity: true }),
        (n) => {
          fc.pre(Number.isFinite(n));
          expect(resolveSweepConfig(['--limit', String(n)]).pkgLimit === n).toBe(true);
          expect(resolveSweepConfig(['--exports', String(n)]).exportCap === n).toBe(true);
        },
      ),
    );
  });

  // (5) Last-wins for string flags: the second distinct value token wins.
  it('last occurrence wins for repeated string flags', () => {
    assertProp(
      fc.property(plainValue, plainValue, (a, b) => {
        fc.pre(a !== b);
        expect(
          resolveSweepConfig(['--packages', a, '--packages', b]).packagesFile,
        ).toBe(b);
        expect(resolveSweepConfig(['--out', a, '--out', b]).outDir).toBe(b);
      }),
    );
  });

  // (5b) Last-wins for numeric flags.
  it('last occurrence wins for repeated numeric flags', () => {
    assertProp(
      fc.property(fc.integer(), fc.integer(), (a, b) => {
        fc.pre(a !== b);
        expect(
          resolveSweepConfig(['--limit', String(a), '--limit', String(b)]).pkgLimit,
        ).toBe(b);
        expect(
          resolveSweepConfig(['--exports', String(a), '--exports', String(b)]).exportCap,
        ).toBe(b);
      }),
    );
  });

  // (6) Determinism: same argv yields deeply-equal results across calls.
  it('is deterministic across repeated calls', () => {
    assertProp(
      fc.property(anyArgv, (argv) => {
        const a = resolveSweepConfig(argv.slice());
        const b = resolveSweepConfig(argv.slice());
        expect(a).toEqual(b);
      }),
    );
  });

  // (7) Empty argv => exact defaults.
  it('returns exact defaults for empty argv', () => {
    expect(resolveSweepConfig([])).toEqual(DEFAULTS);
  });

  // (8) Flag as last token (no following value) => default for that flag.
  it('uses the default when a flag is the last token with no value', () => {
    expect(resolveSweepConfig(['--packages']).packagesFile).toBe(DEFAULTS.packagesFile);
    expect(resolveSweepConfig(['--out']).outDir).toBe(DEFAULTS.outDir);
    expect(resolveSweepConfig(['--limit']).pkgLimit).toBe(DEFAULTS.pkgLimit);
    expect(resolveSweepConfig(['--exports']).exportCap).toBe(DEFAULTS.exportCap);
  });

  // (9) Flag followed by another '--' flag => default for that flag.
  it('uses the default when a flag is followed by another --flag', () => {
    assertProp(
      fc.property(
        fc.constantFrom('--packages', '--out', '--limit', '--exports'),
        fc.string().map((s) => `--${s}`),
        (flag, nextFlag) => {
          const cfg = resolveSweepConfig([flag, nextFlag]);
          // The targeted field must remain its default since the following
          // token begins with '--'.
          if (flag === '--packages') expect(cfg.packagesFile).toBe(DEFAULTS.packagesFile);
          if (flag === '--out') expect(cfg.outDir).toBe(DEFAULTS.outDir);
          if (flag === '--limit') expect(cfg.pkgLimit).toBe(DEFAULTS.pkgLimit);
          if (flag === '--exports') expect(cfg.exportCap).toBe(DEFAULTS.exportCap);
        },
      ),
    );
  });

  // (10) Non-finite numeric value => default for that numeric flag.
  it('uses the default when a numeric flag value is non-finite', () => {
    assertProp(
      fc.property(
        fc.constantFrom('--limit', '--exports'),
        fc.constantFrom('NaN', 'Infinity', '-Infinity', 'abc', '', 'not-a-number'),
        (flag, badValue) => {
          // Guard: a bad value must not itself parse to a finite number.
          fc.pre(!Number.isFinite(Number(badValue)) || badValue.trim() === '');
          const cfg = resolveSweepConfig([flag, badValue]);
          if (flag === '--limit') expect(cfg.pkgLimit).toBe(DEFAULTS.pkgLimit);
          if (flag === '--exports') expect(cfg.exportCap).toBe(DEFAULTS.exportCap);
        },
      ),
    );
  });

  // (11) Absent flag => default, while other present flags still take effect.
  it('uses defaults for absent flags and values for present ones', () => {
    assertProp(
      fc.property(plainValue, fc.integer(), (p, n) => {
        const cfg = resolveSweepConfig(['--packages', p, '--limit', String(n)]);
        expect(cfg.packagesFile).toBe(p);
        expect(cfg.pkgLimit === n).toBe(true);
        // Untouched flags keep defaults.
        expect(cfg.outDir).toBe(DEFAULTS.outDir);
        expect(cfg.exportCap).toBe(DEFAULTS.exportCap);
      }),
    );
  });
});
