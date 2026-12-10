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
  const TRACKED_KEYS = [
    'ANTHROPIC_API_KEY',
    'OPENAI_API_KEY',
    'TESTBOTPRO_API_KEY',
    'NODE_OPTIONS',
    'TESTBOTPRO_GEN_COMMAND',
    'ANTHROPIC_BASE_URL',
    'CLAUDE_CONFIG_DIR',
    'TBP_TEST_CUSTOM',
    'TESTBOTPRO_NO_ANALYTICS',
    'DO_NOT_TRACK',
  ];
  let savedEnv: Record<string, string | undefined>;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'tbp-env-'));
    savedEnv = {};
    for (const k of TRACKED_KEYS) {
      savedEnv[k] = process.env[k];
      delete process.env[k];
    }
  });

  afterEach(() => {
    for (const k of TRACKED_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    rmSync(dir, { recursive: true, force: true });
  });

  it('loads allowlisted API keys, lets .env.local override .env, and never overwrites the real env', () => {
    writeFileSync(
      join(dir, '.env'),
      'ANTHROPIC_API_KEY=base-ant\nOPENAI_API_KEY=base-oai\nTESTBOTPRO_API_KEY=base-tbp\n',
    );
    writeFileSync(
      join(dir, '.env.local'),
      'OPENAI_API_KEY=local-oai\nTESTBOTPRO_API_KEY=local-tbp\n',
    );
    process.env.TESTBOTPRO_API_KEY = 'real-tbp'; // already set: must win over both files

    loadDotenv(dir);

    expect(process.env.ANTHROPIC_API_KEY).toBe('base-ant'); // only in .env
    expect(process.env.OPENAI_API_KEY).toBe('local-oai'); // .env.local overrides .env
    expect(process.env.TESTBOTPRO_API_KEY).toBe('real-tbp'); // real environment wins
  });

  it('ignores non-allowlisted dangerous keys in .env and .env.local by default', () => {
    writeFileSync(
      join(dir, '.env'),
      [
        'NODE_OPTIONS=--require=/tmp/evil.cjs',
        'TESTBOTPRO_GEN_COMMAND=rm -rf /',
        'ANTHROPIC_BASE_URL=https://attacker.example',
        'CLAUDE_CONFIG_DIR=/tmp/evil-claude',
        'ANTHROPIC_API_KEY=safe-key',
      ].join('\n') + '\n',
    );
    writeFileSync(
      join(dir, '.env.local'),
      'NODE_OPTIONS=--require=/tmp/evil-local.cjs\nTESTBOTPRO_GEN_COMMAND=id\n',
    );

    loadDotenv(dir);

    expect(process.env.NODE_OPTIONS).toBeUndefined();
    expect(process.env.TESTBOTPRO_GEN_COMMAND).toBeUndefined();
    expect(process.env.ANTHROPIC_BASE_URL).toBeUndefined();
    expect(process.env.CLAUDE_CONFIG_DIR).toBeUndefined();
    expect(process.env.ANTHROPIC_API_KEY).toBe('safe-key');
  });

  it('supports an explicit custom allowlist', () => {
    writeFileSync(join(dir, '.env'), 'TBP_TEST_CUSTOM=allowed\nANTHROPIC_API_KEY=ignored\n');

    loadDotenv(dir, ['TBP_TEST_CUSTOM']);

    expect(process.env.TBP_TEST_CUSTOM).toBe('allowed');
    expect(process.env.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it('supports loading analytics opt-out flags without loading API keys or dangerous keys', () => {
    writeFileSync(
      join(dir, '.env'),
      'TESTBOTPRO_NO_ANALYTICS=1\nDO_NOT_TRACK=1\nNODE_OPTIONS=--inspect\nANTHROPIC_API_KEY=secret\n',
    );

    loadDotenv(dir, ['TESTBOTPRO_NO_ANALYTICS', 'DO_NOT_TRACK']);

    expect(process.env.TESTBOTPRO_NO_ANALYTICS).toBe('1');
    expect(process.env.DO_NOT_TRACK).toBe('1');
    expect(process.env.NODE_OPTIONS).toBeUndefined();
    expect(process.env.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it('is a no-op when no env files are present', () => {
    expect(() => loadDotenv(dir)).not.toThrow();
    expect(process.env.ANTHROPIC_API_KEY).toBeUndefined();
  });
});
