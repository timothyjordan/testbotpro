import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { relaxCsp } from '../../scripts/site/analyticsInject.mjs';

/** Parse a CSP string into a map of directive -> array of sources. */
function parseCsp(csp: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const raw of csp.split(';')) {
    const tokens = raw.trim().split(/\s+/).filter((t) => t.length > 0);
    if (tokens.length === 0) continue;
    const name = tokens[0]!;
    const sources = tokens.slice(1);
    map.set(name, sources);
  }
  return map;
}

const REQUIRED: Record<string, string[]> = {
  'script-src': ["'unsafe-inline'", 'https://www.googletagmanager.com'],
  'connect-src': [
    "'self'",
    'https://www.google-analytics.com',
    'https://www.googletagmanager.com',
  ],
  'img-src': ['https://www.google-analytics.com'],
  'worker-src': ["'self'", 'blob:'],
};

/** Multiset (source -> count) for a directive's sources. */
function multiset(sources: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of sources) m.set(s, (m.get(s) ?? 0) + 1);
  return m;
}

// A generator for plausible CSP inputs: a random selection of directives,
// each with a random selection of sources drawn from a pool that overlaps the
// required sources (to exercise the de-duplication path).
const directiveNames = [
  'default-src',
  'script-src',
  'connect-src',
  'img-src',
  'worker-src',
  'style-src',
  'font-src',
];

const sourceTokens = [
  "'self'",
  "'unsafe-inline'",
  'blob:',
  'data:',
  'https://www.google-analytics.com',
  'https://www.googletagmanager.com',
  'https://example.com',
];

const cspArb: fc.Arbitrary<string> = fc
  .array(
    fc.record({
      name: fc.constantFrom(...directiveNames),
      sources: fc.uniqueArray(fc.constantFrom(...sourceTokens), {
        maxLength: sourceTokens.length,
      }),
    }),
    { maxLength: directiveNames.length },
  )
  // Keep directive names unique so a well-formed CSP is produced.
  .map((entries) => {
    const seen = new Set<string>();
    const parts: string[] = [];
    for (const e of entries) {
      if (seen.has(e.name)) continue;
      seen.add(e.name);
      parts.push([e.name, ...e.sources].join(' '));
    }
    return parts.join('; ');
  });

describe('relaxCsp: property', () => {
  it('always includes every required source in every required directive', () => {
    fc.assert(
      fc.property(cspArb, (csp) => {
        const map = parseCsp(relaxCsp(csp));
        for (const [directive, sources] of Object.entries(REQUIRED)) {
          expect(map.has(directive)).toBe(true);
          const present = map.get(directive)!;
          for (const src of sources) {
            expect(present).toContain(src);
          }
        }
      }),
    );
  });

  it('is idempotent per directive: relaxing twice yields the same source multiset per directive as once', () => {
    fc.assert(
      fc.property(cspArb, (csp) => {
        const once = relaxCsp(csp);
        const twice = relaxCsp(once);
        const onceMap = parseCsp(once);
        const twiceMap = parseCsp(twice);
        // Same set of directives.
        expect(new Set(twiceMap.keys())).toEqual(new Set(onceMap.keys()));
        // Same multiset of sources within each directive.
        for (const [directive, sources] of twiceMap.entries()) {
          const onceSources = onceMap.get(directive)!;
          expect(multiset(sources)).toEqual(multiset(onceSources));
        }
      }),
    );
  });

  it('never duplicates a source within any directive of the output', () => {
    fc.assert(
      fc.property(cspArb, (csp) => {
        const map = parseCsp(relaxCsp(csp));
        for (const [directive, sources] of map.entries()) {
          const unique = new Set(sources);
          expect(
            sources.length,
            `directive ${directive} has a duplicated source`,
          ).toBe(unique.size);
        }
      }),
    );
  });

  it('returns a string and does not throw for arbitrary CSP inputs', () => {
    fc.assert(
      fc.property(cspArb, (csp) => {
        let out: string | undefined;
        expect(() => {
          out = relaxCsp(csp);
        }).not.toThrow();
        expect(typeof out).toBe('string');
      }),
    );
  });
});
