import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  extractSignatures,
  extractUnitSignature,
  type ExtractedSignature,
} from '../src/spec/extract.js';
import { proposeClaims } from '../src/spec/invariants.js';
import { scaffoldSpec } from '../src/spec/scaffold.js';

const corpus = (p: string) =>
  fileURLToPath(new URL(`../benchmark/corpus/ts-mini/${p}`, import.meta.url));

const unitName = (dir: string): string =>
  (JSON.parse(readFileSync(corpus(`${dir}/meta.json`), 'utf8')) as { unit: string }).unit;

describe('extractSignatures', () => {
  it('reads a function declaration: params, return type, form', () => {
    const [sig] = extractSignatures(
      'export declare function clamp(value: number, min: number, max: number): number;',
    );
    expect(sig!.name).toBe('clamp');
    expect(sig!.form).toBe('function');
    expect(sig!.params).toEqual([
      { name: 'value', type: 'number', optional: false },
      { name: 'min', type: 'number', optional: false },
      { name: 'max', type: 'number', optional: false },
    ]);
    expect(sig!.returnType).toBe('number');
    expect(sig!.hasOverloads).toBe(false);
  });

  it('reads the arrow-const declaration form', () => {
    const [sig] = extractSignatures('export declare const f: (x: string) => string;');
    expect(sig!.name).toBe('f');
    expect(sig!.form).toBe('const');
    expect(sig!.params).toEqual([{ name: 'x', type: 'string', optional: false }]);
    expect(sig!.returnType).toBe('string');
  });

  it('marks optional params', () => {
    const [sig] = extractSignatures('export declare function g(x?: number): number;');
    expect(sig!.params[0]!.optional).toBe(true);
  });

  it('captures the JSDoc summary and @throws', () => {
    const dts = `/**\n * Does a thing.\n * @throws if the input is bad\n */\nexport declare function h(x: number): number;`;
    const sig = extractUnitSignature(dts, 'h');
    expect(sig.jsdoc.summary).toMatch(/Does a thing/);
    expect(sig.jsdoc.throws).toHaveLength(1);
  });

  it('detects overloads (same name, multiple signatures)', () => {
    const dts =
      'export declare function k(x: number): number;\nexport declare function k(x: string): string;';
    expect(extractUnitSignature(dts, 'k').hasOverloads).toBe(true);
  });

  it('throws for a missing unit', () => {
    expect(() => extractUnitSignature('export declare function a(): void;', 'nope')).toThrow(
      /no exported unit named "nope"/,
    );
  });
});

/** Build a signature for template tests, with sensible defaults. */
function sig(over: Partial<ExtractedSignature> & { name: string }): ExtractedSignature {
  return {
    name: over.name,
    params: over.params ?? [],
    returnType: over.returnType,
    jsdoc: over.jsdoc ?? { throws: [], params: {} },
    form: over.form ?? 'function',
    hasOverloads: over.hasOverloads ?? false,
    access: over.access ?? { kind: 'function' },
  };
}
const texts = (s: ExtractedSignature, siblings: ExtractedSignature[] = [s]) =>
  proposeClaims(s, siblings).map((c) => c.text);

describe('invariant templates', () => {
  it('totality fires without @throws and is suppressed with @throws', () => {
    const pure = sig({ name: 'f', params: [{ name: 'x', type: 'number', optional: false }], returnType: 'number' });
    expect(texts(pure)).toContain('must not throw for ordinary, valid inputs of the declared types');
    const partial = sig({ ...pure, jsdoc: { throws: ['if bad'], params: {} } });
    expect(texts(partial)).not.toContain('must not throw for ordinary, valid inputs of the declared types');
  });

  it('return-postcondition states the result type, and skips void', () => {
    expect(texts(sig({ name: 'f', returnType: 'number' }))).toContain('the result is a `number`');
    expect(texts(sig({ name: 'f', returnType: 'void' }))).not.toContain('the result is a `void`');
  });

  it('idempotence fires for a single-arg normalizer, not for multi-arg', () => {
    const normalize = sig({
      name: 'normalize',
      params: [{ name: 's', type: 'string', optional: false }],
      returnType: 'string',
    });
    expect(texts(normalize)).toContain('applying it twice is the same as applying it once (f(f(x)) equals f(x))');
    const clamp = sig({
      name: 'clamp',
      params: [
        { name: 'v', type: 'number', optional: false },
        { name: 'lo', type: 'number', optional: false },
        { name: 'hi', type: 'number', optional: false },
      ],
      returnType: 'number',
    });
    expect(texts(clamp)).not.toContain('applying it twice is the same as applying it once (f(f(x)) equals f(x))');
  });

  it('round-trip fires for an encode/decode pair', () => {
    const encode = sig({ name: 'encode', params: [{ name: 'x', type: 'Buf', optional: false }], returnType: 'string' });
    const decode = sig({ name: 'decode', params: [{ name: 's', type: 'string', optional: false }], returnType: 'Buf' });
    expect(texts(encode, [encode, decode])).toContain('decode(encode(x)) equals x (round-trips)');
    // Only one half present -> no claim.
    expect(texts(encode, [encode])).not.toContain('decode(encode(x)) equals x (round-trips)');
  });

  it('array-shrink and array-permutation fire by name + array shape', () => {
    const uniq = sig({ name: 'uniq', params: [{ name: 'xs', type: 'number[]', optional: false }], returnType: 'number[]' });
    expect(texts(uniq)).toContain('the result is no longer than the input (length <= input length)');
    expect(texts(uniq)).toContain('every element of the result also appears in the input');
    const sort = sig({ name: 'sort', params: [{ name: 'xs', type: 'number[]', optional: false }], returnType: 'number[]' });
    expect(texts(sort)).toContain('the result is a permutation of the input (same elements, same count)');
  });

  it('comparator-laws fire for compare(a,b): number', () => {
    const cmp = sig({
      name: 'compare',
      params: [
        { name: 'a', type: 'number', optional: false },
        { name: 'b', type: 'number', optional: false },
      ],
      returnType: 'number',
    });
    expect(texts(cmp)).toContain('compare(a, b) and compare(b, a) have opposite signs (antisymmetry)');
    expect(texts(cmp)).toContain('compare(a, a) is 0');
  });

  it('arg-immutability fires for a reference-type param, not for all-value params', () => {
    const refParam = sig({ name: 'f', params: [{ name: 'xs', type: 'number[]', optional: false }], returnType: 'number' });
    expect(texts(refParam)).toContain('must not mutate its arguments');
    const valueParams = sig({
      name: 'g',
      params: [{ name: 'a', type: 'number', optional: false }, { name: 'b', type: 'number', optional: false }],
      returnType: 'number',
    });
    expect(texts(valueParams)).not.toContain('must not mutate its arguments');
  });

  it('comparator-laws fire for a sign-union return and a compare-ish name (compareVersions)', () => {
    const cv = sig({
      name: 'compareVersions',
      params: [
        { name: 'a', type: 'string', optional: false },
        { name: 'b', type: 'string', optional: false },
      ],
      returnType: '0 | 1 | -1',
    });
    expect(texts(cv)).toContain('compareVersions(a, b) and compareVersions(b, a) have opposite signs (antisymmetry)');
    expect(texts(cv)).toContain('compareVersions(a, a) is 0');
    // a non-comparator name with a number return does not fire
    const add = sig({
      name: 'add',
      params: [{ name: 'a', type: 'number', optional: false }, { name: 'b', type: 'number', optional: false }],
      returnType: 'number',
    });
    expect(texts(add).some((t) => /antisymmetry/.test(t))).toBe(false);
  });

  it('involution fires for reverse, sort-orderedness for sort, extremum for max', () => {
    const rev = sig({ name: 'reverse', params: [{ name: 'xs', type: 'number[]', optional: false }], returnType: 'number[]' });
    expect(texts(rev)).toContain('applying it twice returns the original (f(f(x)) equals x)');
    const sort = sig({ name: 'sort', params: [{ name: 'xs', type: 'number[]', optional: false }], returnType: 'number[]' });
    expect(texts(sort)).toContain('the result is in non-decreasing order (each element is <= the next)');
    const max = sig({ name: 'max', params: [{ name: 'xs', type: 'number[]', optional: false }], returnType: 'number' });
    expect(texts(max)).toContain('for a non-empty input, the result equals one of its elements and is >= all of them');
  });
});

describe('scaffold input-domain guidance', () => {
  it('the rendered draft tells the generator not to assume behavior on special values', () => {
    const { markdown } = scaffoldSpec({ implPath: corpus('clamp/correct.ts'), unit: 'clamp' });
    expect(markdown).toMatch(/do not assume behavior on special values \(NaN, Infinity/);
  });
});

describe('scaffoldSpec round-trips through parseSpecMarkdown', () => {
  it('clamp: postcondition + totality, all docs authority 3', () => {
    const { bundle, markdown } = scaffoldSpec({ implPath: corpus('clamp/correct.ts'), unit: 'clamp' });
    expect(bundle.unit).toBe('clamp');
    expect(bundle.description).toMatch(/inclusive range/);
    expect(bundle.claims).toHaveLength(2);
    expect(bundle.claims.every((c) => c.source === 'docs' && c.authority === 3)).toBe(true);
    expect(bundle.claims[0]!.text).toBe('the result is a `number`');
    expect(bundle.claims[1]!).toMatchObject({ kind: 'negative' });
    expect(bundle.claims[1]!.text).toMatch(/must not throw/);
    // No implementation body fragment leaks into the spec.
    expect(markdown).not.toMatch(/if \(value|return value|return min/);
  });

  it('uniq: array-shrink + immutability + postcondition + totality', () => {
    const { bundle } = scaffoldSpec({ implPath: corpus('uniq/correct.ts'), unit: 'uniq' });
    const all = bundle.claims.map((c) => c.text);
    expect(all).toContain('the result is a `number[]`');
    expect(all).toContain('must not throw for ordinary, valid inputs of the declared types');
    expect(all).toContain('must not mutate its arguments');
    expect(all).toContain('the result is no longer than the input (length <= input length)');
    expect(bundle.claims.every((c) => c.authority === 3)).toBe(true);
  });
});

describe('independence: the engine reads only the façade', () => {
  it.each(['clamp', 'slugify', 'gcd', 'uniq'])(
    '%s: correct and buggy variants produce byte-identical specs',
    (dir) => {
      const unit = unitName(dir);
      const correct = scaffoldSpec({ implPath: corpus(`${dir}/correct.ts`), unit }).markdown;
      const buggy = scaffoldSpec({ implPath: corpus(`${dir}/buggy.ts`), unit }).markdown;
      expect(buggy).toBe(correct);
    },
  );
});
