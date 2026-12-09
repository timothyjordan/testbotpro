import { describe, expect, it } from 'vitest';
import type { LanguageAdapter } from '../../src/languages/types.js';

export interface LanguageAdapterContractFixture {
  /** Absolute path to the real implementation file. */
  implPath: string;
  /** Name of the exported/public unit that must appear in the façade. */
  unitName: string;
  /** Distinct string inside the implementation body that MUST NOT appear in the façade or failure output. */
  bodySentinel: string;
  /** Clean test file using `adapter.subjectSpecifier` that passes against `implPath`. */
  passingTestCode: string;
  /** Expected test block names extracted from `passingTestCode` (can be empty if adapter uses file-level fallback). */
  expectedBlockNames: string[];
  /** Clean test file using `adapter.subjectSpecifier` that fails an assertion against `implPath`. */
  failingTestCode: string;
  /** Test file that attempts to bypass the barrier (absolute import or direct fs read of `implPath`). */
  barrierBypassTestCode: string;
}

/**
 * Shared conformance test suite for any `LanguageAdapter`.
 *
 * Every in-tree language adapter should call this helper in its test file so
 * the black-box barrier, isolated execution, and barrier-bypass detection stay
 * enforced across all languages.
 */
export function runLanguageAdapterContractTests(
  name: string,
  getAdapter: () => LanguageAdapter,
  getFixture: () => LanguageAdapterContractFixture,
): void {
  describe(`LanguageAdapter contract: ${name}`, () => {
    it('generateFacade exposes public declarations and never leaks implementation bodies', () => {
      const adapter = getAdapter();
      const fixture = getFixture();
      const facade = adapter.generateFacade(fixture.implPath);
      expect(facade).toContain(fixture.unitName);
      expect(facade).not.toContain(fixture.bodySentinel);
    });

    it('runUnitTest runs a passing test cleanly against the real implementation', async () => {
      const adapter = getAdapter();
      const fixture = getFixture();
      const result = await adapter.runUnitTest({
        testCode: fixture.passingTestCode,
        subjectPath: fixture.implPath,
      });
      expect(result.ran).toBe(true);
      expect(result.cases.length).toBeGreaterThan(0);
      expect(result.cases.every((c) => c.status === 'passed')).toBe(true);
    }, 30_000);

    it('runUnitTest reports assertion failures without leaking the implementation body', async () => {
      const adapter = getAdapter();
      const fixture = getFixture();
      const result = await adapter.runUnitTest({
        testCode: fixture.failingTestCode,
        subjectPath: fixture.implPath,
      });
      expect(result.ran).toBe(true);
      const failed = result.cases.filter((c) => c.status === 'failed');
      expect(failed.length).toBeGreaterThan(0);
      for (const c of failed) {
        expect(c.failureMessage ?? '').not.toContain(fixture.bodySentinel);
      }
    }, 30_000);

    it('lintBarrier accepts clean subject imports and flags barrier bypasses', () => {
      const adapter = getAdapter();
      const fixture = getFixture();
      const clean = adapter.lintBarrier({
        testCode: fixture.passingTestCode,
        allowedSpecifier: adapter.subjectSpecifier,
        subjectPath: fixture.implPath,
      });
      expect(clean).toEqual([]);

      const bypassed = adapter.lintBarrier({
        testCode: fixture.barrierBypassTestCode,
        allowedSpecifier: adapter.subjectSpecifier,
        subjectPath: fixture.implPath,
      });
      expect(bypassed.length).toBeGreaterThan(0);
    });

    it('extractTestBlocks extracts per-case blocks from a test file', () => {
      const adapter = getAdapter();
      const fixture = getFixture();
      const blocks = adapter.extractTestBlocks(fixture.passingTestCode);
      for (const expectedName of fixture.expectedBlockNames) {
        expect(blocks.some((b) => b.name === expectedName)).toBe(true);
      }
    });
  });
}
