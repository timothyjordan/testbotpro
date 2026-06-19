import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolvePackageTarget } from '../src/pipeline/resolvePackage.js';

let root: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'tbp-resolve-'));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** Create a fake installed package directory and return its path. */
function pkgDir(name: string, pkgJson: object, files: Record<string, string>): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify(pkgJson));
  for (const [rel, content] of Object.entries(files)) writeFileSync(join(dir, rel), content);
  return dir;
}

describe('resolvePackageTarget', () => {
  it('resolves from an exports map (import + types conditions)', () => {
    const dir = pkgDir(
      'modern',
      { name: 'modern', exports: { '.': { types: './index.d.ts', import: './index.mjs' } } },
      { 'index.mjs': 'export const x = 1', 'index.d.ts': 'export declare const x: number;' },
    );
    const r = resolvePackageTarget(dir);
    expect(r?.impl).toBe(join(dir, 'index.mjs'));
    expect(r?.types).toBe(join(dir, 'index.d.ts'));
  });

  it('resolves from main + types', () => {
    const dir = pkgDir(
      'classic',
      { name: 'classic', main: 'lib/index.js', types: 'lib/index.d.ts' },
      {},
    );
    mkdirSync(join(dir, 'lib'));
    writeFileSync(join(dir, 'lib/index.js'), 'module.exports = {}');
    writeFileSync(join(dir, 'lib/index.d.ts'), 'export {};');
    const r = resolvePackageTarget(dir);
    expect(r?.impl).toBe(join(dir, 'lib/index.js'));
    expect(r?.types).toBe(join(dir, 'lib/index.d.ts'));
  });

  it('falls back to a sibling .d.ts next to the runtime entry', () => {
    const dir = pkgDir(
      'sibling',
      { name: 'sibling', main: 'index.js' },
      { 'index.js': 'module.exports = {}', 'index.d.ts': 'export {};' },
    );
    expect(resolvePackageTarget(dir)?.types).toBe(join(dir, 'index.d.ts'));
  });

  it('returns null when no types resolve', () => {
    const dir = pkgDir('untyped', { name: 'untyped', main: 'index.js' }, { 'index.js': 'module.exports = {}' });
    expect(resolvePackageTarget(dir)).toBeNull();
  });

  it('retargets a namespace-default barrel to its sub-module (query-string style)', () => {
    const dir = pkgDir(
      'nsdefault',
      { name: 'nsdefault', types: './index.d.ts', main: './index.js' },
      {
        'index.d.ts': "import * as q from './base.js';\nexport default q;\n",
        'index.js': "import * as q from './base.js';\nexport default q;\n",
        'base.d.ts': 'export declare function parse(s: string): object;\n',
        'base.js': 'export function parse(s) { return {} }\n',
      },
    );
    const r = resolvePackageTarget(dir);
    expect(r?.types).toBe(join(dir, 'base.d.ts'));
    expect(r?.impl).toBe(join(dir, 'base.js'));
  });
});
