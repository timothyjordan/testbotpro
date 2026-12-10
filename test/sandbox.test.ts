import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { generateFacade } from '../src/sandbox/facade.js';
import { parseVitestJson, runGeneratedTest, sanitizeFailureMessage } from '../src/sandbox/execute.js';
import { buildObservations } from '../src/pipeline/observe.js';
import { isMatcherCrash, triage } from '../src/triage/mechanical.js';

const SUBJECT = fileURLToPath(new URL('./fixtures/sample-clamp.ts', import.meta.url));
const CONNECTED_SUBJECT = fileURLToPath(
  new URL('./fixtures/facade-scope/subject.ts', import.meta.url),
);

describe('generateFacade (the black-box barrier)', () => {
  const facade = generateFacade(SUBJECT);

  it('exposes the public signature and types', () => {
    expect(facade).toMatch(/function clamp/);
    expect(facade).toMatch(/value: number/);
    expect(facade).toMatch(/min: number/);
    expect(facade).toMatch(/: number/);
  });

  it('preserves the JSDoc description', () => {
    expect(facade).toMatch(/Clamp a number/);
  });

  it('NEVER leaks the implementation body', () => {
    // The decisive assertion: body-only details are physically absent.
    expect(facade).not.toMatch(/MAGIC_BODY_MARKER/);
    expect(facade).not.toMatch(/4242/);
    expect(facade).not.toMatch(/if \(value < min\)/);
    expect(facade).not.toMatch(/return value/);
  });
});

describe('generateFacade (scoped to the unit, not the import graph)', () => {
  const facade = generateFacade(CONNECTED_SUBJECT);

  it('exposes the unit own exports', () => {
    expect(facade).toMatch(/function decide/);
    expect(facade).toMatch(/interface Outcome/);
  });

  it('inlines types referenced by the unit signature, transitively', () => {
    // decide(input: HelperInput) -> HelperInput references Methodology.
    expect(facade).toMatch(/interface HelperInput/);
    expect(facade).toMatch(/Methodology/);
  });

  it('drops unrelated sibling runtime exports and unreferenced types', () => {
    expect(facade).not.toMatch(/siblingHelper/);
    expect(facade).not.toMatch(/SIBLING_CONST/);
    expect(facade).not.toMatch(/do-not-leak-me/);
    expect(facade).not.toMatch(/UnusedShape/);
  });

  it('drops cross-module import lines (types are inlined instead)', () => {
    expect(facade).not.toMatch(/from ['"]\.\/helpers/);
  });

  it('preserves JSDoc and never leaks the body marker', () => {
    expect(facade).toMatch(/carries intended behavior/);
    expect(facade).not.toMatch(/SECRET_BODY_MARKER/);
    expect(facade).not.toMatch(/9999/);
  });
});

describe('runGeneratedTest (two-process execution)', () => {
  it('runs tests against the real implementation and reports pass/fail', async () => {
    const testCode = `
      import { describe, it, expect } from 'vitest';
      import { clamp } from '@subject';
      describe('clamp', () => {
        it('returns the value when in range', () => { expect(clamp(5, 0, 10)).toBe(5); });
        it('clamps below min', () => { expect(clamp(-3, 0, 10)).toBe(0); });
        it('deliberately wrong expectation', () => { expect(clamp(5, 0, 10)).toBe(999); });
      });
    `;
    const result = await runGeneratedTest({ testCode, subjectPath: SUBJECT });

    expect(result.ran).toBe(true);
    expect(result.cases).toHaveLength(3);
    const passed = result.cases.filter((c) => c.status === 'passed');
    const failed = result.cases.filter((c) => c.status === 'failed');
    expect(passed).toHaveLength(2);
    expect(failed).toHaveLength(1);
    expect(failed[0]?.failureMessage).toBeTruthy();
  }, 30_000);

  it('reports a file-level error when the test cannot load', async () => {
    const testCode = `
      import { describe, it, expect } from 'vitest';
      import { doesNotExist } from '@subject';
      describe('x', () => { it('y', () => { expect(doesNotExist()).toBe(1); }); });
    `;
    const result = await runGeneratedTest({ testCode, subjectPath: SUBJECT });
    expect(result.ran === false || result.cases.some((c) => c.status === 'failed')).toBe(true);
  }, 30_000);

  it('ignores it.skip and it.todo so they produce 0 failed cases and 0 candidate-bug findings', async () => {
    const testCode = `
      import { describe, it, expect } from 'vitest';
      import { clamp } from '@subject';
      describe('clamp', () => {
        it('passes in range', () => { expect(clamp(5, 0, 10)).toBe(5); });
        it.skip('skipped case', () => { expect(clamp(5, 0, 10)).toBe(999); });
        it.todo('todo case');
      });
    `;
    const run1 = await runGeneratedTest({ testCode, subjectPath: SUBJECT });
    const run2 = await runGeneratedTest({ testCode, subjectPath: SUBJECT });

    expect(run1.ran).toBe(true);
    expect(run1.cases.filter((c) => c.status === 'failed')).toHaveLength(0);
    expect(run1.cases).toHaveLength(1);
    expect(run1.cases[0]?.status).toBe('passed');

    const findings = triage({
      unit: 'clamp',
      observations: buildObservations([run1, run2]),
      testCode,
      specText: 'Clamp a number to [min, max].',
    });
    expect(findings.filter((f) => f.classification === 'candidate-bug')).toHaveLength(0);
    expect(findings).toHaveLength(0);
  }, 30_000);

  it('surfaces a throwing beforeAll hook per-suite alongside other failures while ignoring deliberate it.skip', async () => {
    const testCode = `
      import { beforeAll, describe, it, expect } from 'vitest';
      import { clamp } from '@subject';
      describe('suite a', () => {
        it('passes', () => { expect(clamp(5, 0, 10)).toBe(5); });
        it('real assertion failure', () => { expect(clamp(5, 0, 10)).toBe(999); });
        it.skip('deliberate skip in a', () => { expect(clamp(5, 0, 10)).toBe(999); });
      });
      describe('suite b', () => {
        beforeAll(() => { throw new Error('setup boom'); });
        it('blocked by hook', () => { expect(clamp(5, 0, 10)).toBe(5); });
        it.skip('deliberate skip in b', () => { expect(clamp(5, 0, 10)).toBe(999); });
      });
    `;
    const run1 = await runGeneratedTest({ testCode, subjectPath: SUBJECT });
    const run2 = await runGeneratedTest({ testCode, subjectPath: SUBJECT });

    expect(run1.ran).toBe(true);
    expect(run1.cases.map((c) => `${c.status}:${c.name}`)).toEqual([
      'passed:suite a passes',
      'failed:suite a real assertion failure',
      'failed:suite b blocked by hook',
    ]);
    const hookCase = run1.cases.find((c) => c.name === 'suite b blocked by hook');
    expect(hookCase?.failureMessage).toContain('setup boom');

    const findings = triage({
      unit: 'clamp',
      observations: buildObservations([run1, run2]),
      testCode,
      specText: 'Clamp a number to [min, max].',
    });
    expect(findings.map((f) => f.testName)).toEqual([
      'suite a real assertion failure',
      'suite b blocked by hook',
    ]);
  }, 30_000);
});

describe('parseVitestJson', () => {
  it('ignores skipped, pending, and todo statuses and keeps passed and failed', () => {
    const json = JSON.stringify({
      testResults: [
        {
          status: 'failed',
          assertionResults: [
            { fullName: 'suite passes', status: 'passed', failureMessages: [] },
            { fullName: 'suite fails', status: 'failed', failureMessages: ['expected 1 to be 2'] },
            { fullName: 'suite skipped', status: 'skipped', failureMessages: [] },
            { fullName: 'suite pending', status: 'pending', failureMessages: [] },
            { fullName: 'suite todo', status: 'todo', failureMessages: [] },
          ],
        },
      ],
    });
    const parsed = parseVitestJson(json);
    expect(parsed.ran).toBe(true);
    expect(parsed.cases).toEqual([
      { name: 'suite passes', status: 'passed', failureMessage: undefined },
      { name: 'suite fails', status: 'failed', failureMessage: 'expected 1 to be 2' },
    ]);
  });

  it('converts only suiteError-annotated skipped assertions into failed cases', () => {
    const json = JSON.stringify({
      testResults: [
        {
          status: 'failed',
          message: '',
          assertionResults: [
            { fullName: 'ok suite passes', status: 'passed', failureMessages: [] },
            { fullName: 'ok suite deliberate skip', status: 'skipped', failureMessages: [] },
            {
              fullName: 'broken suite skipped by hook',
              status: 'skipped',
              failureMessages: [],
              suiteError: 'Error: setup boom',
            },
          ],
        },
      ],
    });
    const parsed = parseVitestJson(json);
    expect(parsed.ran).toBe(true);
    expect(parsed.cases).toEqual([
      { name: 'ok suite passes', status: 'passed', failureMessage: undefined },
      {
        name: 'broken suite skipped by hook',
        status: 'failed',
        failureMessage: 'Error: setup boom',
      },
    ]);
  });
});

describe('generateFacade JS/ESM/CJS and .d.mts/.d.cts support (AUD-014)', () => {
  it('generates a scoped facade for multi-file JSDoc .js modules', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tbp-facade-js-'));
    try {
      writeFileSync(
        join(dir, 'b.js'),
        [
          '/** @typedef {{ id: string; score: number }} Item */',
          '/** @typedef {{ unused: boolean }} UnusedType */',
          'export const SIBLING_SECRET = 12345;',
          '/** @param {Item} item */',
          'export function helperScore(item) { return item.score * 2; }',
        ].join('\n'),
        'utf8',
      );
      writeFileSync(
        join(dir, 'a.js'),
        [
          "import { helperScore } from './b.js';",
          '/** @typedef {import("./b.js").Item} Item */',
          '/** Compute total score for an item. @param {Item} item @returns {number} */',
          'export function totalScore(item) { return helperScore(item) + 1; }',
        ].join('\n'),
        'utf8',
      );

      const facade = generateFacade(join(dir, 'a.js'));
      expect(facade).toMatch(/function totalScore/);
      expect(facade).toMatch(/Compute total score/);
      expect(facade).not.toMatch(/SIBLING_SECRET/);
      expect(facade).not.toMatch(/helperScore/);
      expect(facade).not.toMatch(/UnusedType/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('generates facades for .mts and .mjs modules (.d.mts output)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tbp-facade-esm-'));
    try {
      writeFileSync(
        join(dir, 'calc.mts'),
        [
          '/** Double a number. */',
          'export function doubleMts(n: number): number { return n * 2; }',
        ].join('\n'),
        'utf8',
      );
      writeFileSync(
        join(dir, 'calc.mjs'),
        [
          '/** Triple a number. @param {number} n @returns {number} */',
          'export function tripleMjs(n) { return n * 3; }',
        ].join('\n'),
        'utf8',
      );

      const mtsFacade = generateFacade(join(dir, 'calc.mts'));
      expect(mtsFacade).toMatch(/function doubleMts\(n: number\): number/);
      expect(mtsFacade).toMatch(/Double a number/);
      expect(mtsFacade).not.toMatch(/return n \* 2/);

      const mjsFacade = generateFacade(join(dir, 'calc.mjs'));
      expect(mjsFacade).toMatch(/function tripleMjs\(n: number\): number/);
      expect(mjsFacade).toMatch(/Triple a number/);
      expect(mjsFacade).not.toMatch(/return n \* 3/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('spec-only isolation sanitization (AUD-027)', () => {
  it('excludes non-JSDoc block comments and line comments from facades', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tbp-facade-jsdoc-'));
    try {
      writeFileSync(
        join(dir, 'types.ts'),
        [
          '/* INTERNAL_TYPE_BLOCK_SECRET */',
          '/** Public payload description. */',
          'export interface Payload { value: number; }',
          '/** Detached JSDoc before line comment. */',
          '// INTERNAL_INTERLEAVED_LINE_SECRET',
          'export interface Extra { flag: boolean; }',
        ].join('\n'),
        'utf8',
      );
      writeFileSync(
        join(dir, 'entry.ts'),
        [
          "import type { Payload, Extra } from './types.js';",
          '/* INTERNAL_ENTRY_BLOCK_SECRET */',
          '// INTERNAL_ENTRY_LINE_SECRET',
          '/** Public process description. */',
          'export function processPayload(p: Payload, e: Extra): number {',
          '  return e.flag ? p.value : 0;',
          '}',
        ].join('\n'),
        'utf8',
      );

      const facade = generateFacade(join(dir, 'entry.ts'));
      expect(facade).toMatch(/Public process description/);
      expect(facade).toMatch(/Public payload description/);
      expect(facade).not.toMatch(/INTERNAL_TYPE_BLOCK_SECRET/);
      expect(facade).not.toMatch(/INTERNAL_INTERLEAVED_LINE_SECRET/);
      expect(facade).not.toMatch(/INTERNAL_ENTRY_BLOCK_SECRET/);
      expect(facade).not.toMatch(/INTERNAL_ENTRY_LINE_SECRET/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('preserves template literal types containing // and strips member comments in sibling .d.ts files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tbp-facade-tpl-'));
    try {
      writeFileSync(
        join(dir, 'sibling.d.ts'),
        [
          'export interface SiblingConfig {',
          '  /** Public member docs. */',
          '  endpoint: string;',
          '  // SECRET_MEMBER_LINE_COMMENT',
          '  /* SECRET_MEMBER_BLOCK_COMMENT */',
          '  retries: number;',
          '  // SECRET_TRAILING_BEFORE_BRACE',
          '}',
        ].join('\n'),
        'utf8',
      );
      writeFileSync(
        join(dir, 'entry.d.ts'),
        [
          "import type { SiblingConfig } from './sibling.js';",
          'export type Url = `${string}://${string}`;',
          '/** @param {number} n // count */',
          'export declare function connect(url: Url, cfg: SiblingConfig, n: number): void;',
        ].join('\n'),
        'utf8',
      );

      const facade = generateFacade(join(dir, 'entry.d.ts'));
      expect(facade).toContain('export type Url = `${string}://${string}`;');
      expect(facade).toContain('/** @param {number} n // count */');
      expect(facade).toContain('export declare function connect(url: Url, cfg: SiblingConfig, n: number): void;');
      expect(facade).toMatch(/Public member docs/);
      expect(facade).not.toMatch(/SECRET_MEMBER_LINE_COMMENT/);
      expect(facade).not.toMatch(/SECRET_MEMBER_BLOCK_COMMENT/);
      expect(facade).not.toMatch(/SECRET_TRAILING_BEFORE_BRACE/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('strips subjectPath stack frames and paths from failureMessage while keeping assertions', () => {
    const subjectPath = '/tmp/repo/src/secret-impl.ts';
    const raw = [
      'Error: invalid input for /tmp/repo/src/secret-impl.ts',
      '    at secretHelper (/tmp/repo/src/secret-impl.ts:42:11)',
      ' ❯ secretHelper /tmp/repo/src/secret-impl.ts:42:11',
      '    at generated.test.ts:10:5',
    ].join('\n');

    const sanitized = sanitizeFailureMessage(raw, subjectPath);
    expect(sanitized).not.toContain(subjectPath);
    expect(sanitized).not.toContain('secretHelper');
    expect(sanitized).toContain('Error: invalid input for @subject');
    expect(sanitized).toContain('    at @subject');
    expect(sanitized).toContain('generated.test.ts:10:5');
  });

  it('preserves subject crash classification when a getter throws inside chai toEqual', () => {
    const subjectPath = '/tmp/repo/src/secret-impl.ts';
    const raw = [
      'TypeError: getter boom',
      '    at Object.get value (/tmp/repo/src/secret-impl.ts:9:11)',
      '    at deepEqual (/tmp/repo/node_modules/chai/index.js:123:5)',
      '    at generated.test.ts:5:18',
    ].join('\n');

    const sanitized = sanitizeFailureMessage(raw, subjectPath);
    expect(sanitized).not.toContain(subjectPath);
    expect(sanitized).not.toContain('get value');
    expect(isMatcherCrash(sanitized)).toBe(false);
  });

  it('does not rewrite unrelated node_modules frames matching a root-level basename like index.js', () => {
    const subjectPath = join(process.cwd(), 'index.js');
    const raw = [
      'TypeError: invalid property path',
      '    at deepEqual (/x/node_modules/@vitest/expect/dist/index.js:1:1)',
      '    at generated.test.ts:5:18',
    ].join('\n');

    const sanitized = sanitizeFailureMessage(raw, subjectPath);
    expect(sanitized).toContain('/x/node_modules/@vitest/expect/dist/index.js:1:1');
    expect(isMatcherCrash(sanitized)).toBe(true);
  });

  it('runGeneratedTest never leaks subjectPath when the subject throws', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tbp-exec-sanitize-'));
    const subjectFile = join(dir, 'throwing-subject.ts');
    try {
      writeFileSync(
        subjectFile,
        'export function boom(): never { throw new Error("kaboom"); }\n',
        'utf8',
      );
      const testCode = `
        import { describe, it, expect } from 'vitest';
        import { boom } from '@subject';
        describe('boom', () => {
          it('returns a value', () => { expect(boom()).toBe(1); });
        });
      `;
      const result = await runGeneratedTest({ testCode, subjectPath: subjectFile });
      expect(result.ran).toBe(true);
      expect(result.cases).toHaveLength(1);
      expect(result.cases[0]!.status).toBe('failed');
      expect(result.cases[0]!.failureMessage).toContain('kaboom');
      expect(result.cases[0]!.failureMessage).not.toContain(subjectFile);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
