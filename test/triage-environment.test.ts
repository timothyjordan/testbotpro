import { describe, expect, it } from 'vitest';
import { isEnvironmentError, triage } from '../src/triage/mechanical.js';

const TEST_CODE =
  "import { u } from '@subject';\n" +
  "describe('u', () => { it('does X', () => { u(); }); });";

function triageOne(failureMessage: string) {
  return triage({
    unit: 'u',
    observations: [{ name: 'u does X', statuses: ['failed', 'failed', 'failed'], failureMessage }],
    testCode: TEST_CODE,
    specText: '# u\n- does X',
  });
}

describe('isEnvironmentError', () => {
  it('matches unambiguous module-resolution / import-load failures', () => {
    expect(isEnvironmentError("Error: Cannot find module 'left-pad'")).toBe(true);
    expect(isEnvironmentError('Cannot find package "@scope/dep" imported from x')).toBe(true);
    expect(isEnvironmentError('[ERR_MODULE_NOT_FOUND]: ...')).toBe(true);
    expect(isEnvironmentError("Failed to resolve import './missing' from 'generated.test.ts'")).toBe(
      true,
    );
  });

  it('does NOT match ambiguous runtime errors or ordinary assertions', () => {
    // could be a real export bug, so left for the stage-2 classifier
    expect(isEnvironmentError('TypeError: Server is not a constructor')).toBe(false);
    expect(isEnvironmentError('AssertionError: expected 1 to be 2')).toBe(false);
    expect(isEnvironmentError(undefined)).toBe(false);
  });
});

describe('triage classifies environment failures keyless', () => {
  it('a stable module-resolution failure is environment, not candidate-bug', () => {
    const [f] = triageOne("Error: Cannot find module '@modelcontextprotocol/sdk'");
    expect(f!.classification).toBe('environment');
    expect(f!.confidence).toBe(0.1);
  });

  it('a stable assertion failure stays a candidate-bug (no over-broadening)', () => {
    const [f] = triageOne('AssertionError: expected 1 to be 2');
    expect(f!.classification).toBe('candidate-bug');
  });
});
