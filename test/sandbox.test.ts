import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { generateFacade } from '../src/sandbox/facade.js';
import { runGeneratedTest } from '../src/sandbox/execute.js';

const SUBJECT = fileURLToPath(new URL('./fixtures/sample-clamp.ts', import.meta.url));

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
});
