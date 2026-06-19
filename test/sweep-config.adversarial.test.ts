import { describe, it, expect } from 'vitest';
import { resolveSweepConfig } from '../src/study/sweepConfig.js';

describe('resolveSweepConfig (adversarial)', () => {
  it('returns an object with all four keys present', () => {
    const cfg = resolveSweepConfig([]);
    expect(cfg).toHaveProperty('packagesFile');
    expect(cfg).toHaveProperty('outDir');
    expect(cfg).toHaveProperty('pkgLimit');
    expect(cfg).toHaveProperty('exportCap');
  });

  it('with empty argv returns exactly the documented defaults', () => {
    expect(resolveSweepConfig([])).toEqual({
      packagesFile: 'packages.json',
      outDir: 'results',
      pkgLimit: 1000,
      exportCap: 5,
    });
  });

  it('--packages with a following value sets packagesFile to that token', () => {
    const cfg = resolveSweepConfig(['--packages', 'ai-packages.json']);
    expect(cfg.packagesFile).toBe('ai-packages.json');
  });

  it('--out with a following value sets outDir to that token', () => {
    const cfg = resolveSweepConfig(['--out', 'my-results-dir']);
    expect(cfg.outDir).toBe('my-results-dir');
  });

  it('--limit with a numeric following token sets pkgLimit to the parsed number', () => {
    const cfg = resolveSweepConfig(['--limit', '7']);
    expect(cfg.pkgLimit).toBe(7);
  });

  it('--exports with a numeric following token sets exportCap to the parsed number', () => {
    const cfg = resolveSweepConfig(['--exports', '42']);
    expect(cfg.exportCap).toBe(42);
  });

  it('absent flags fall back to defaults while a present flag is applied', () => {
    const cfg = resolveSweepConfig(['--limit', '12']);
    expect(cfg.pkgLimit).toBe(12);
    expect(cfg.packagesFile).toBe('packages.json');
    expect(cfg.outDir).toBe('results');
    expect(cfg.exportCap).toBe(5);
  });

  it('a string flag as the last token (no following value) takes its default', () => {
    const cfg = resolveSweepConfig(['--packages']);
    expect(cfg.packagesFile).toBe('packages.json');
  });

  it('a numeric flag as the last token (no following value) takes its default', () => {
    const cfg = resolveSweepConfig(['--limit']);
    expect(cfg.pkgLimit).toBe(1000);
  });

  it('a flag followed by another flag (begins with --) takes its default; the next flag still parses', () => {
    const cfg = resolveSweepConfig(['--packages', '--limit', '3']);
    expect(cfg.packagesFile).toBe('packages.json');
    expect(cfg.pkgLimit).toBe(3);
  });

  it('--out followed by another flag takes its default', () => {
    const cfg = resolveSweepConfig(['--out', '--exports', '9']);
    expect(cfg.outDir).toBe('results');
    expect(cfg.exportCap).toBe(9);
  });

  it('a numeric flag whose following token is non-numeric takes its default', () => {
    const cfg = resolveSweepConfig(['--limit', 'abc']);
    expect(cfg.pkgLimit).toBe(1000);
  });

  it('--exports with a non-finite (NaN-yielding) token takes its default', () => {
    const cfg = resolveSweepConfig(['--exports', 'notanumber']);
    expect(cfg.exportCap).toBe(5);
  });

  it('repeated string flag: the last occurrence wins', () => {
    const cfg = resolveSweepConfig(['--packages', 'first.json', '--packages', 'last.json']);
    expect(cfg.packagesFile).toBe('last.json');
  });

  it('repeated numeric flag: the last occurrence wins', () => {
    const cfg = resolveSweepConfig(['--limit', '1', '--limit', '2', '--limit', '3']);
    expect(cfg.pkgLimit).toBe(3);
  });

  it('combined argv setting all four fields', () => {
    const cfg = resolveSweepConfig([
      '--packages', 'combined.json',
      '--out', 'combined-out',
      '--limit', '250',
      '--exports', '8',
    ]);
    expect(cfg).toEqual({
      packagesFile: 'combined.json',
      outDir: 'combined-out',
      pkgLimit: 250,
      exportCap: 8,
    });
  });

  it('does not mutate the input argv array', () => {
    const argv = ['--packages', 'x.json', '--limit', '5'];
    const copy = [...argv];
    resolveSweepConfig(argv);
    expect(argv).toEqual(copy);
  });

  it('does not throw and does not mutate a frozen argv array', () => {
    const argv = Object.freeze(['--out', 'frozen', '--exports', '11']) as string[];
    expect(() => resolveSweepConfig(argv)).not.toThrow();
    expect(argv).toEqual(['--out', 'frozen', '--exports', '11']);
  });

  it('is total: does not throw for assorted string[] inputs', () => {
    expect(() => resolveSweepConfig([])).not.toThrow();
    expect(() => resolveSweepConfig(['garbage', 'tokens', 'with', 'no', 'flags'])).not.toThrow();
    expect(() => resolveSweepConfig(['--unknown', '--limit'])).not.toThrow();
    expect(() => resolveSweepConfig(['--limit', '--limit', '--limit'])).not.toThrow();
    expect(() => resolveSweepConfig(['', '--packages', ''])).not.toThrow();
  });

  it('numeric fields are always numbers and string fields are always strings (defaults)', () => {
    const cfg = resolveSweepConfig([]);
    expect(typeof cfg.packagesFile).toBe('string');
    expect(typeof cfg.outDir).toBe('string');
    expect(typeof cfg.pkgLimit).toBe('number');
    expect(typeof cfg.exportCap).toBe('number');
  });

  it('numeric fields stay numbers even when their token is non-numeric', () => {
    const cfg = resolveSweepConfig(['--limit', 'abc', '--exports', 'xyz']);
    expect(typeof cfg.pkgLimit).toBe('number');
    expect(typeof cfg.exportCap).toBe('number');
  });

  it('string fields stay strings when set from tokens', () => {
    const cfg = resolveSweepConfig(['--packages', 'p.json', '--out', 'o']);
    expect(typeof cfg.packagesFile).toBe('string');
    expect(typeof cfg.outDir).toBe('string');
  });
});
