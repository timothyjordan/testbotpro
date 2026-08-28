import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { isExternalRef } from '../../scripts/site/agentReadableCheck.mjs';

// Property-based tests for isExternalRef, derived from the spec only.
// Contract recap:
// - false for '', whitespace, data:/blob:/# prefixes
// - for //host/.. and http(s)://host/.. : true iff host NOT in allowedHosts (case-insensitive)
// - relative refs (no scheme, not starting with //) => false

// A generator for plausible host labels: lowercase alnum segments joined by dots.
const hostArb = fc
  .array(
    fc.stringMatching(/^[a-z0-9]{1,8}$/),
    { minLength: 1, maxLength: 4 },
  )
  .map((segs) => segs.join('.'))
  .filter((h) => h.length > 0);

// A path that never introduces a new host and never starts a query/hash on its own.
const pathArb = fc
  .array(fc.stringMatching(/^[a-z0-9._-]{1,8}$/), { minLength: 0, maxLength: 4 })
  .map((segs) => '/' + segs.join('/'));

// Randomly re-case a string to exercise case-insensitivity.
function recase(s: string, seed: number): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i);
    out += ((seed >> (i % 31)) & 1) === 1 ? c.toUpperCase() : c.toLowerCase();
  }
  return out;
}

describe('isExternalRef — properties', () => {
  it('any host NOT in allowedHosts makes an absolute https URL external', () => {
    fc.assert(
      fc.property(hostArb, pathArb, fc.array(hostArb), (host, path, allowed) => {
        // Ensure the host is genuinely absent (case-insensitive) from allowedHosts.
        const cleaned = allowed.filter((h) => h.toLowerCase() !== host.toLowerCase());
        expect(isExternalRef(`https://${host}${path}`, cleaned)).toBe(true);
        expect(isExternalRef(`//${host}${path}`, cleaned)).toBe(true);
      }),
    );
  });

  it('adding the host to allowedHosts flips the result to false (internal)', () => {
    fc.assert(
      fc.property(hostArb, pathArb, fc.array(hostArb), (host, path, extra) => {
        const allowed = [...extra, host];
        expect(isExternalRef(`https://${host}${path}`, allowed)).toBe(false);
        expect(isExternalRef(`http://${host}${path}`, allowed)).toBe(false);
        expect(isExternalRef(`//${host}${path}`, allowed)).toBe(false);
      }),
    );
  });

  it('host membership is case-insensitive on both sides', () => {
    fc.assert(
      fc.property(hostArb, pathArb, fc.integer(), (host, path, seed) => {
        const urlHost = recase(host, seed);
        const listHost = recase(host, seed * 2 + 1);
        expect(isExternalRef(`https://${urlHost}${path}`, [listHost])).toBe(false);
      }),
    );
  });

  it('query/hash after the host do not change host membership', () => {
    fc.assert(
      fc.property(hostArb, fc.stringMatching(/^[a-z0-9=&_-]{0,10}$/), (host, tail) => {
        // host is allowed => internal regardless of what follows a ? or #
        expect(isExternalRef(`https://${host}?${tail}`, [host])).toBe(false);
        expect(isExternalRef(`https://${host}#${tail}`, [host])).toBe(false);
        // host is not allowed => external regardless of the tail
        expect(isExternalRef(`https://${host}?${tail}`, [])).toBe(true);
        expect(isExternalRef(`https://${host}#${tail}`, [])).toBe(true);
      }),
    );
  });

  it('relative refs (no scheme, not starting with //) are always false', () => {
    // Build strings that are neither absolute http(s), protocol-relative, data:, blob:, nor '#'.
    const relArb = fc
      .stringMatching(/^[a-z0-9][a-z0-9._/-]{0,20}$/)
      .filter(
        (s) =>
          !s.startsWith('//') &&
          !/^https?:\/\//i.test(s) &&
          !/^data:/i.test(s) &&
          !/^blob:/i.test(s) &&
          !s.startsWith('#'),
      );
    fc.assert(
      fc.property(relArb, fc.array(hostArb), (rel, allowed) => {
        expect(isExternalRef(rel, allowed)).toBe(false);
      }),
    );
  });

  it('empty and whitespace-only strings are always false', () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[ \t\n\r]*$/),
        fc.array(hostArb),
        (ws, allowed) => {
          expect(isExternalRef(ws, allowed)).toBe(false);
        },
      ),
    );
  });

  it('data:/blob:/# prefixed refs are always false (case-insensitive)', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('data:', 'DATA:', 'Data:', 'blob:', 'BLOB:', 'Blob:', '#'),
        fc.stringMatching(/^[a-z0-9,/:._-]{0,15}$/),
        fc.array(hostArb),
        (prefix, rest, allowed) => {
          expect(isExternalRef(prefix + rest, allowed)).toBe(false);
        },
      ),
    );
  });

  it('always returns a boolean and never throws for string inputs', () => {
    fc.assert(
      fc.property(fc.string(), fc.array(fc.string()), (url, allowed) => {
        const r = isExternalRef(url, allowed);
        expect(typeof r).toBe('boolean');
      }),
    );
  });
});
