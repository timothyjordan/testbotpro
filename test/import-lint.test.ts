import { describe, expect, it } from 'vitest';
import { importBarrierLint } from '../src/triage/importLint.js';

describe('importBarrierLint', () => {
  it('allows @subject, @target, @cli, bare packages, and in-dir relative imports', () => {
    for (const allowedSpecifier of ['@subject', '@target', '@cli']) {
      const code = `
        import { describe, it, expect } from 'vitest';
        import * as fc from 'fast-check';
        import { test } from '@playwright/test';
        import assert from 'node:assert/strict';
        import { target } from '${allowedSpecifier}';
        import { helper } from './local-helper.js';
        describe('clean', () => { it('works', () => { expect(target).toBeDefined(); }); });
      `;
      expect(importBarrierLint({ testCode: code, allowedSpecifier })).toEqual([]);
    }
  });

  it('flags static absolute POSIX path imports', () => {
    const code = `
      import { describe, it, expect } from 'vitest';
      import { clamp } from '/home/me/project/src/clamp.ts';
      describe('bypass', () => { it('bypasses', () => { expect(clamp(1, 0, 2)).toBe(1); }); });
    `;
    const violations = importBarrierLint({ testCode: code, allowedSpecifier: '@subject' });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      kind: 'absolute-import',
      specifier: '/home/me/project/src/clamp.ts',
    });
    expect(violations[0]!.message).toContain('/home/me/project/src/clamp.ts');
    expect(violations[0]!.message).toContain('@subject');
  });

  it('flags static Windows drive and file:// URL imports', () => {
    const code = `
      import { a } from 'C:\\\\Users\\\\dev\\\\src\\\\a.ts';
      import { b } from 'file:///home/me/project/src/b.ts';
    `;
    const violations = importBarrierLint({ testCode: code, allowedSpecifier: '@subject' });
    expect(violations.map((v) => v.kind)).toEqual(['absolute-import', 'file-url-import']);
    expect(violations.map((v) => v.specifier)).toEqual([
      'C:\\Users\\dev\\src\\a.ts',
      'file:///home/me/project/src/b.ts',
    ]);
  });

  it('flags parent-directory traversal imports and re-exports', () => {
    const code = `
      import { a } from '../src/clamp.ts';
      export { b } from '/abs/path/b.ts';
    `;
    const violations = importBarrierLint({ testCode: code, allowedSpecifier: '@subject' });
    expect(violations.map((v) => v.kind)).toEqual(['parent-escape-import', 'absolute-import']);
  });

  it('flags dynamic import() and require() with literal absolute paths', () => {
    const code = `
      import { describe, it } from 'vitest';
      describe('dynamic', () => {
        it('loads impl', async () => {
          const mod = await import('/home/me/project/src/clamp.ts');
          const cjs = require('file:///home/me/project/src/other.js');
          console.log(mod, cjs);
        });
      });
    `;
    const violations = importBarrierLint({ testCode: code, allowedSpecifier: '@subject' });
    expect(violations).toHaveLength(2);
    expect(violations[0]).toMatchObject({
      kind: 'dynamic-import',
      specifier: '/home/me/project/src/clamp.ts',
    });
    expect(violations[1]).toMatchObject({
      kind: 'dynamic-import',
      specifier: 'file:///home/me/project/src/other.js',
    });
  });

  it('allows dynamic import() of the allowed specifier or bare packages', () => {
    const code = `
      const mod = await import('@target');
      const v = await import('vitest');
    `;
    expect(importBarrierLint({ testCode: code, allowedSpecifier: '@target' })).toEqual([]);
  });

  it('flags node:fs reads targeting subjectPath and ignores unrelated paths', () => {
    const subjectPath = '/home/me/project/src/clamp.ts';
    const code = `
      import { readFileSync } from 'node:fs';
      import fs from 'node:fs/promises';
      import { clamp } from '@subject';
      const src = readFileSync('/home/me/project/src/clamp.ts', 'utf8');
      const src2 = await fs.readFile('file:///home/me/project/src/clamp.ts', 'utf8');
      const fixture = readFileSync('/tmp/unrelated-fixture.json', 'utf8');
    `;
    const violations = importBarrierLint({
      testCode: code,
      allowedSpecifier: '@subject',
      subjectPath,
    });
    expect(violations).toHaveLength(2);
    expect(violations.every((v) => v.kind === 'fs-subject-read')).toBe(true);
    expect(violations.map((v) => v.specifier)).toEqual([
      '/home/me/project/src/clamp.ts',
      'file:///home/me/project/src/clamp.ts',
    ]);
  });

  it('deduplicates repeated identical violations', () => {
    const code = `
      import { a } from '/abs/clamp.ts';
      import { b } from '/abs/clamp.ts';
    `;
    const violations = importBarrierLint({ testCode: code, allowedSpecifier: '@subject' });
    expect(violations).toHaveLength(1);
  });
});
