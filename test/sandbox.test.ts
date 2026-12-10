import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { generateFacade } from '../src/sandbox/facade.js';
import { parseVitestJson, runGeneratedTest } from '../src/sandbox/execute.js';
import { buildObservations } from '../src/pipeline/observe.js';
import { triage } from '../src/triage/mechanical.js';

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
