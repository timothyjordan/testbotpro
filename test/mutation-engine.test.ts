import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { BuiltinMutationEngine } from '../src/mutation/builtin.js';
import { readMutationEngineId, resolveMutationEngine } from '../src/mutation/resolve.js';
import { offsetOf, spliceRange } from '../src/mutation/source.js';

const clampPath = fileURLToPath(
  new URL('../benchmark/corpus/ts-mini/clamp/correct.ts', import.meta.url),
);
const clampSource = readFileSync(clampPath, 'utf8');

// mod/correct.ts is the JSDoc-led, multi-line function that exposed the Stryker
// off-by-one: its mutations live on the return line, one line below the signature.
const modPath = fileURLToPath(new URL('../benchmark/corpus/ts-mini/mod/correct.ts', import.meta.url));
const modSource = readFileSync(modPath, 'utf8');

/** Syntax-error messages for a source, via the TS parser. Empty = well-formed. */
function syntaxErrors(src: string): string[] {
  const sf = ts.createSourceFile('m.ts', src, ts.ScriptTarget.ES2022, false, ts.ScriptKind.TS);
  const diags = (sf as unknown as { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics;
  return (diags ?? []).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
}

// Whether the Stryker optional dependency is installed in this environment.
const STRYKER_AVAILABLE = await (async () => {
  try {
    await import('@stryker-mutator/instrumenter');
    return true;
  } catch {
    return false;
  }
})();

describe('source helpers', () => {
  it('spliceRange replaces a half-open range', () => {
    expect(spliceRange('abcdef', 2, 4, 'XY')).toBe('abXYef');
  });

  it('offsetOf maps 1-based line / 0-based column to an offset', () => {
    const src = 'ab\ncde\nf';
    expect(offsetOf(src, 1, 0)).toBe(0);
    expect(offsetOf(src, 2, 1)).toBe(4); // 'd'
    expect(src[offsetOf(src, 2, 1)]).toBe('d');
  });
});

describe('BuiltinMutationEngine', () => {
  it('mutates clamp into standalone sources that differ from the original', async () => {
    const mutants = await new BuiltinMutationEngine().mutate({
      filePath: clampPath,
      source: clampSource,
    });
    expect(mutants.length).toBeGreaterThan(0);
    for (const m of mutants) {
      expect(m.mutatedSource).not.toBe(clampSource);
      expect(m.location.startLine).toBeGreaterThanOrEqual(1);
      expect(m.id).toMatch(/^m\d+$/);
    }
  });

  it('produces a relational mutant of the upper-bound check on line 4', async () => {
    const mutants = await new BuiltinMutationEngine().mutate({
      filePath: clampPath,
      source: clampSource,
    });
    // The `value > max` check is on line 4; at least one mutant flips it such
    // that clamp(15,0,10) would no longer return max — the kind an adversarial
    // test kills.
    const line4 = mutants.filter((m) => m.location.startLine === 4);
    expect(line4.length).toBeGreaterThan(0);
    expect(line4.some((m) => /value (<|<=) max/.test(m.mutatedSource))).toBe(true);
  });

  it('is deterministic', async () => {
    const eng = new BuiltinMutationEngine();
    const a = await eng.mutate({ filePath: clampPath, source: clampSource });
    const b = await eng.mutate({ filePath: clampPath, source: clampSource });
    expect(b.map((m) => m.mutatedSource)).toEqual(a.map((m) => m.mutatedSource));
  });
});

describe('resolveMutationEngine', () => {
  it('reads the engine id from the environment (default stryker)', () => {
    expect(readMutationEngineId({})).toBe('stryker');
    expect(readMutationEngineId({ TESTBOTPRO_MUTATION_ENGINE: 'builtin' })).toBe('builtin');
    expect(readMutationEngineId({ TESTBOTPRO_MUTATION_ENGINE: 'nonsense' })).toBe('stryker');
  });

  it('returns the built-in engine when forced', async () => {
    const eng = await resolveMutationEngine({ id: 'builtin' });
    expect(eng).toBeInstanceOf(BuiltinMutationEngine);
  });

  it('returns an injected engine verbatim', async () => {
    const stub = { mutate: async () => [] };
    expect(await resolveMutationEngine({ engine: stub })).toBe(stub);
  });

  it('default resolves to a working engine (stryker, or builtin fallback)', async () => {
    const eng = await resolveMutationEngine();
    const mutants = await eng.mutate({ filePath: clampPath, source: clampSource });
    expect(mutants.length).toBeGreaterThan(0);
  });
});

describe.skipIf(!STRYKER_AVAILABLE)('StrykerMutationEngine', () => {
  it('instruments clamp into standalone mutants differing at the reported line', async () => {
    const { StrykerMutationEngine } = await import('../src/mutation/stryker.js');
    const mutants = await (await StrykerMutationEngine.create()).mutate({
      filePath: clampPath,
      source: clampSource,
    });
    expect(mutants.length).toBeGreaterThan(0);
    for (const m of mutants) {
      expect(m.mutatedSource).not.toBe(clampSource);
      expect(m.operator).toBeTruthy();
      expect(m.location.startLine).toBeGreaterThanOrEqual(1);
    }
    // At least one relational mutant of the upper-bound check (the killable kind).
    expect(mutants.some((m) => /value (<|<=) max/.test(m.mutatedSource))).toBe(true);
  }, 30_000);

  // Regression for TJ-801: Stryker reports 0-based lines, so an unshifted splice
  // landed one line too high and corrupted the signature into non-compiling TS,
  // which the benchmark counted as survived (false 0% mutation scores).
  it('produces only well-formed, parseable mutants (no off-by-one corruption)', async () => {
    const { StrykerMutationEngine } = await import('../src/mutation/stryker.js');
    const engine = await StrykerMutationEngine.create();

    for (const [path, source] of [
      [clampPath, clampSource],
      [modPath, modSource],
    ] as const) {
      const mutants = await engine.mutate({ filePath: path, source });
      expect(mutants.length).toBeGreaterThan(0);
      for (const m of mutants) {
        expect(
          syntaxErrors(m.mutatedSource),
          `mutant [${m.operator}] did not parse:\n${m.mutatedSource}`,
        ).toEqual([]);
      }
    }
  }, 30_000);

  it('places mod arithmetic mutants on the return line, not the signature', async () => {
    const { StrykerMutationEngine } = await import('../src/mutation/stryker.js');
    const mutants = await (await StrykerMutationEngine.create()).mutate({
      filePath: modPath,
      source: modSource,
    });
    const arith = mutants.filter((m) => m.operator === 'ArithmeticOperator');
    expect(arith.length).toBeGreaterThan(0);
    // The mutated operator lands in the `return ...` expression (e.g. `% n` -> `* n`,
    // `+ n` -> `- n`), so the signature line stays valid and the function still parses.
    expect(arith.some((m) => /return[^\n]*(\* n|- n)/.test(m.mutatedSource))).toBe(true);
  }, 30_000);
});
