import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NAME, VERSION } from '../src/version.js';

const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'),
) as { name: string; version: string };

describe('version', () => {
  it('reads name and version from package.json (no drift)', () => {
    expect(NAME).toBe(pkg.name);
    expect(VERSION).toBe(pkg.version);
  });

  it('exposes a semver-shaped version', () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });
});
