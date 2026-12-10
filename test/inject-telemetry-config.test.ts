import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { injectTelemetryConfig, loadEnvLocal } from '../scripts/inject-telemetry-config.mjs';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tbp-inject-telemetry-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('scripts/inject-telemetry-config.mjs', () => {
  it('parses export prefixes, matching quotes, CRLF, comments, and ignores invalid keys', () => {
    const dir = makeTempDir();
    const envPath = join(dir, '.env.local');
    writeFileSync(
      envPath,
      [
        '# comment line',
        '',
        'export GA4_MEASUREMENT_ID="G-EXPORT123"',
        "GA4_MP_API_SECRET='secret-val'",
        'SINGLE_DOUBLE_QUOTE="',
        "SINGLE_SINGLE_QUOTE='",
        'INVALID-KEY=ignored',
        'NO_EQUALS_LINE',
      ].join('\r\n'),
      'utf8',
    );

    const env: Record<string, string | undefined> = {};
    loadEnvLocal(envPath, env);

    expect(env.GA4_MEASUREMENT_ID).toBe('G-EXPORT123');
    expect(env.GA4_MP_API_SECRET).toBe('secret-val');
    // Single quote character has length < 2 and must not be sliced to empty string.
    expect(env.SINGLE_DOUBLE_QUOTE).toBe('"');
    expect(env.SINGLE_SINGLE_QUOTE).toBe("'");
    expect(env['INVALID-KEY']).toBeUndefined();
  });

  it('fills keys whose value is undefined while preserving already-set env vars', () => {
    const dir = makeTempDir();
    const envPath = join(dir, '.env.local');
    writeFileSync(
      envPath,
      'GA4_MEASUREMENT_ID=G-FROMFILE\nGA4_MP_API_SECRET=from-file\nEMPTY_KEPT=from-file\n',
      'utf8',
    );

    const env: Record<string, string | undefined> = {
      GA4_MEASUREMENT_ID: undefined,
      GA4_MP_API_SECRET: 'from-real-env',
      EMPTY_KEPT: '',
    };
    loadEnvLocal(envPath, env);

    expect(env.GA4_MEASUREMENT_ID).toBe('G-FROMFILE');
    expect(env.GA4_MP_API_SECRET).toBe('from-real-env');
    expect(env.EMPTY_KEPT).toBe('');
  });

  it('generates src/generated/telemetry-config.ts from .env.local values', () => {
    const dir = makeTempDir();
    writeFileSync(
      join(dir, '.env.local'),
      'export GA4_MEASUREMENT_ID="G-TEST999"\nGA4_MP_API_SECRET=\'sec-999\'\n',
      'utf8',
    );

    const env: Record<string, string | undefined> = {};
    const result = injectTelemetryConfig(dir, env);

    expect(result.measurementId).toBe('G-TEST999');
    expect(result.apiSecret).toBe('sec-999');

    const generated = readFileSync(join(dir, 'src/generated/telemetry-config.ts'), 'utf8');
    expect(generated).toContain('export const GA4_MEASUREMENT_ID: string | null = "G-TEST999";');
    expect(generated).toContain('export const GA4_MP_API_SECRET: string | null = "sec-999";');
  });

  it('writes null values when neither env nor .env.local defines GA4 keys', () => {
    const dir = makeTempDir();
    const env: Record<string, string | undefined> = {};
    const result = injectTelemetryConfig(dir, env);

    expect(result.measurementId).toBeNull();
    expect(result.apiSecret).toBeNull();

    const generated = readFileSync(join(dir, 'src/generated/telemetry-config.ts'), 'utf8');
    expect(generated).toContain('export const GA4_MEASUREMENT_ID: string | null = null;');
    expect(generated).toContain('export const GA4_MP_API_SECRET: string | null = null;');
  });
});
