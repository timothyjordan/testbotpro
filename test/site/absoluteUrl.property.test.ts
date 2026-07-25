import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { absoluteUrl } from '../../scripts/site/agentReadable.mjs';

// Black-box property tests derived from the absoluteUrl spec ONLY.
// Contract: strip all trailing slash(es) from siteUrl, then concatenate path.

// An origin without a trailing slash: a scheme plus at least one non-slash char.
const originArb = fc
  .tuple(
    fc.constantFrom('https://', 'http://'),
    fc.stringMatching(/^[a-z0-9.-]+$/).filter((s) => s.length > 0 && !s.endsWith('/')),
  )
  .map(([scheme, host]) => scheme + host);

// An absolute path beginning with "/" and containing no further characters that
// would be stripped as "trailing slashes of the origin" (the path is not modified).
const pathArb = fc
  .stringMatching(/^[a-zA-Z0-9/_.-]*$/)
  .map((rest) => '/' + rest);

describe('absoluteUrl (property)', () => {
  it('origin without trailing slash + absolute path === origin + path', () => {
    fc.assert(
      fc.property(originArb, pathArb, (origin, path) => {
        expect(absoluteUrl(origin, path)).toBe(origin + path);
      }),
    );
  });

  it('adding N trailing slashes to the origin does not change the result', () => {
    fc.assert(
      fc.property(originArb, pathArb, fc.integer({ min: 0, max: 12 }), (origin, path, n) => {
        const withSlashes = origin + '/'.repeat(n);
        const base = absoluteUrl(origin, path);
        expect(absoluteUrl(withSlashes, path)).toBe(base);
      }),
    );
  });

  it('always returns a string ending with the path', () => {
    fc.assert(
      fc.property(originArb, pathArb, fc.integer({ min: 0, max: 12 }), (origin, path, n) => {
        const result = absoluteUrl(origin + '/'.repeat(n), path);
        expect(typeof result).toBe('string');
        expect(result.endsWith(path)).toBe(true);
      }),
    );
  });
});
