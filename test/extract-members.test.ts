import { describe, expect, it } from 'vitest';
import { extractSignatures, extractUnitSignature } from '../src/spec/extract.js';

const byName = (dts: string) => new Map(extractSignatures(dts).map((s) => [s.name, s]));

describe('extractSignatures reaches container members', () => {
  it('emits instance and static class methods, skipping constructor and private', () => {
    const m = byName(`export declare class Box {
      constructor(n: number);
      add(x: number): number;
      static of(n: number): Box;
      private secret(): void;
    }`);
    expect([...m.keys()].sort()).toEqual(['Box#add', 'Box.of']);

    expect(m.get('Box#add')!.access).toEqual({
      kind: 'class-instance',
      container: 'Box',
      member: 'add',
      isDefault: undefined,
    });
    expect(m.get('Box#add')!.params).toEqual([{ name: 'x', type: 'number', optional: false }]);
    expect(m.get('Box#add')!.returnType).toBe('number');

    expect(m.get('Box.of')!.access.kind).toBe('class-static');
  });

  it('emits callable members of an exported object (method and function-property)', () => {
    const m = byName(`export declare const api: {
      encode(s: string): string;
      decode: (s: string) => string;
      version: string;
    };`);
    expect([...m.keys()].sort()).toEqual(['api.decode', 'api.encode']);
    expect(m.get('api.encode')!.access).toEqual({
      kind: 'object-method',
      container: 'api',
      member: 'encode',
      isDefault: undefined,
    });
    // a non-callable property is not a unit
    expect(m.has('api.version')).toBe(false);
  });

  it('names a default-export object container `default`', () => {
    const m = byName(`declare const _impl: { run(x: number): number };
    export default _impl;`);
    expect([...m.keys()]).toEqual(['default.run']);
    expect(m.get('default.run')!.access).toEqual({
      kind: 'object-method',
      container: 'default',
      member: 'run',
      isDefault: true,
    });
  });

  it('emits namespace functions', () => {
    const m = byName(`export declare namespace math {
      function add(a: number, b: number): number;
    }`);
    expect([...m.keys()]).toEqual(['math.add']);
    expect(m.get('math.add')!.access).toEqual({
      kind: 'namespace',
      container: 'math',
      member: 'add',
    });
  });

  it('keeps top-level functions bare with a function access path', () => {
    const m = byName('export declare function parse(s: string): object;');
    expect([...m.keys()]).toEqual(['parse']);
    expect(m.get('parse')!.access).toEqual({ kind: 'function' });
  });

  it('extractUnitSignature resolves a qualified member name', () => {
    const sig = extractUnitSignature(
      'export declare class Box { add(x: number): number; }',
      'Box#add',
    );
    expect(sig.access.kind).toBe('class-instance');
    expect(sig.returnType).toBe('number');
  });
});
