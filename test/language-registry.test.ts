import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_LANGUAGE_ID,
  getLanguageAdapter,
  listLanguageAdapters,
  registerLanguageAdapter,
  resolveLanguageAdapter,
  unregisterLanguageAdapter,
  typescriptAdapter,
  type LanguageAdapter,
} from '../src/languages/index.js';

describe('language adapter registry', () => {
  afterEach(() => {
    for (const adapter of listLanguageAdapters()) {
      if (adapter.id !== DEFAULT_LANGUAGE_ID) unregisterLanguageAdapter(adapter.id);
    }
  });

  it('registers typescript as the default adapter', () => {
    expect(getLanguageAdapter('typescript')).toBe(typescriptAdapter);
    expect(resolveLanguageAdapter({})).toBe(typescriptAdapter);
  });

  it('resolves TS, JS, and compound .d.ts/.d.mts/.d.cts extensions to typescript', () => {
    for (const filePath of [
      'src/clamp.ts',
      'src/App.tsx',
      'src/mod.mts',
      'src/mod.cts',
      'src/mod.js',
      'src/mod.mjs',
      'src/mod.cjs',
      'dist/index.d.ts',
      'dist/index.d.mts',
      'dist/index.d.cts',
    ]) {
      expect(resolveLanguageAdapter({ filePath }).id).toBe('typescript');
    }
  });

  it('prefers explicit language over file extension', () => {
    const custom: LanguageAdapter = {
      ...typescriptAdapter,
      id: 'custom-lang',
      extensions: ['.cust'],
    };
    registerLanguageAdapter(custom);
    expect(resolveLanguageAdapter({ language: 'custom-lang', filePath: 'src/foo.ts' })).toBe(custom);
  });

  it('throws an actionable error for unsupported extensions mentioning E2E modes', () => {
    expect(() => resolveLanguageAdapter({ filePath: 'src/math.py' })).toThrow(
      /\.py[\s\S]*typescript[\s\S]*e2e-http/,
    );
  });

  it('throws a clear error for unknown adapter ids', () => {
    expect(() => getLanguageAdapter('cobol')).toThrow(/Unknown language adapter "cobol"/);
  });
});
