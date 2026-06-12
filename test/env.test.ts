import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadDotenv, parseDotenv } from '../src/env.js';

describe('parseDotenv', () => {
  it('parses KEY=VALUE, skipping blanks and comments', () => {
    expect(parseDotenv('A=1\n\n# a comment\nB=two')).toEqual([
      ['A', '1'],
      ['B', 'two'],
    ]);
  });

  it('tolerates a leading export and strips matching surrounding quotes', () => {
    expect(parseDotenv('export A="hello"\nB=\'x y\'\nC=z')).toEqual([
      ['A', 'hello'],
      ['B', 'x y'],
      ['C', 'z'],
    ]);
  });

  it('keeps = inside the value and ignores malformed keys', () => {
    expect(parseDotenv('TOKEN=sk-ant-a=b=c\n1BAD=nope\nnoequals')).toEqual([
      ['TOKEN', 'sk-ant-a=b=c'],
    ]);
  });
});

describe('loadDotenv', () => {
  let dir: string;
  const KEYS = ['TBP_TEST_ONLY', 'TBP_TEST_LOCAL', 'TBP_TEST_REAL'];

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'tbp-env-'));
    for (const k of KEYS) delete process.env[k];
  });

  afterEach(() => {
    for (const k of KEYS) delete process.env[k];
    rmSync(dir, { recursive: true, force: true });
  });

  it('loads .env, lets .env.local override it, and never overwrites the real env', () => {
    writeFileSync(join(dir, '.env'), 'TBP_TEST_ONLY=base\nTBP_TEST_LOCAL=base\nTBP_TEST_REAL=base\n');
    writeFileSync(join(dir, '.env.local'), 'TBP_TEST_LOCAL=local\nTBP_TEST_REAL=local\n');
    process.env.TBP_TEST_REAL = 'real'; // already set: must win over both files

    loadDotenv(dir);

    expect(process.env.TBP_TEST_ONLY).toBe('base'); // only in .env
    expect(process.env.TBP_TEST_LOCAL).toBe('local'); // .env.local overrides .env
    expect(process.env.TBP_TEST_REAL).toBe('real'); // real environment wins
  });

  it('is a no-op when no env files are present', () => {
    expect(() => loadDotenv(dir)).not.toThrow();
    expect(process.env.TBP_TEST_ONLY).toBeUndefined();
  });
});
