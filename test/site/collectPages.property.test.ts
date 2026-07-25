import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { collectPages } from '../../scripts/site/agentReadable.mjs';

// Black-box property tests for collectPages, derived from the spec/facade only.
//
// Properties asserted:
//   1. length preserved (one Page per source)
//   2. output order is independent of input order (permuting input => identical slug order)
//   3. "index" (when present) is first in the output
//   4. all non-index output slugs are in ascending lexicographic order
//   5. the input array is not mutated
//
// Slugs are restricted to distinct lowercase-ascii strings. For pure lowercase
// ascii, JS code-unit ordering and locale ordering agree, so "ascending
// lexicographic" is unambiguous and we can compute the expected order safely.

const slugsOf = (pages: { slug: string }[]) => pages.map((p) => p.slug);
const toSource = (slug: string) => ({ slug, content: `# ${slug} heading\n\nbody\n` });

// Fisher-Yates shuffle driven by fast-check so the permutation is reproducible.
function shuffle<T>(arr: T[], swaps: number[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const s = swaps.length ? (swaps[(a.length - 1 - i) % swaps.length] ?? 0) : 0;
    const j = s % (i + 1);
    const ai = a[i] as T;
    a[i] = a[j] as T;
    a[j] = ai;
  }
  return a;
}

// Arbitrary set of distinct lowercase-ascii slugs (0..12 of them), optionally
// including "index".
const distinctSlugs = fc
  .uniqueArray(
    fc.stringMatching(/^[a-z]{1,8}$/),
    { minLength: 0, maxLength: 12 },
  );

describe('collectPages (property)', () => {
  it('preserves length: one Page per input source', () => {
    fc.assert(
      fc.property(distinctSlugs, (slugs) => {
        const out = collectPages(slugs.map(toSource));
        expect(out).toHaveLength(slugs.length);
      }),
    );
  });

  it('is order-independent: any permutation of the same set yields the same slug order', () => {
    fc.assert(
      fc.property(distinctSlugs, fc.array(fc.nat(), { maxLength: 20 }), (slugs, swaps) => {
        const sources = slugs.map(toSource);
        const baseline = slugsOf(collectPages(sources));
        const permuted = slugsOf(collectPages(shuffle(sources, swaps)));
        expect(permuted).toEqual(baseline);
      }),
    );
  });

  it('places "index" first whenever it is present', () => {
    fc.assert(
      fc.property(
        distinctSlugs.filter((s) => !s.includes('index')),
        (rest) => {
          const sources = [...rest, 'index'].map(toSource);
          const out = slugsOf(collectPages(sources));
          expect(out[0]).toBe('index');
        },
      ),
    );
  });

  it('orders all non-index slugs ascending lexicographically', () => {
    fc.assert(
      fc.property(distinctSlugs, (slugs) => {
        const out = slugsOf(collectPages(slugs.map(toSource)));
        const nonIndex = out.filter((s) => s !== 'index');
        const expected = [...nonIndex].sort(); // code-unit sort == lexicographic for lowercase ascii
        expect(nonIndex).toEqual(expected);
      }),
    );
  });

  it('never places "index" anywhere but first, and every input slug appears exactly once', () => {
    fc.assert(
      fc.property(distinctSlugs, (slugs) => {
        const out = slugsOf(collectPages(slugs.map(toSource)));
        // index, if present, only at position 0
        expect(out.indexOf('index')).toBe(out.includes('index') ? 0 : -1);
        // same multiset of slugs in and out
        expect([...out].sort()).toEqual([...slugs].sort());
      }),
    );
  });

  it('does not mutate the caller input array', () => {
    fc.assert(
      fc.property(distinctSlugs, (slugs) => {
        const sources = slugs.map(toSource);
        const before = [...sources];
        collectPages(sources);
        expect(sources).toEqual(before); // same order and element identities
        sources.forEach((s, i) => expect(s).toBe(before[i]));
      }),
    );
  });
});
