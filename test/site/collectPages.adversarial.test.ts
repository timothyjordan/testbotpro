import { describe, it, expect } from 'vitest';
import { collectPages } from '../../scripts/site/agentReadable.mjs';

// Black-box adversarial tests for collectPages, derived from the spec/facade only.
//
// Contract under test:
//   collectPages(sources: { slug, content }[]): Page[]
//   - exactly one Page per source (length preserved)
//   - "index" slug first, all other slugs ascending lexicographic
//   - output order independent of input order
//   - input array not mutated
//
// Each source gets a "# Title" heading so every page has a title per the facade.
const src = (slug: string) => ({ slug, content: `# ${slug} title\n\nbody for ${slug}\n` });

const slugsOf = (pages: { slug: string }[]) => pages.map((p) => p.slug);

describe('collectPages (adversarial)', () => {
  it('puts index first then the rest ascending, from out-of-order input', () => {
    const input = [src('charlie'), src('index'), src('alpha'), src('bravo')];
    const out = collectPages(input);
    expect(slugsOf(out)).toEqual(['index', 'alpha', 'bravo', 'charlie']);
  });

  it('preserves length: one Page per source', () => {
    const input = [src('index'), src('zeta'), src('delta'), src('gamma'), src('beta')];
    const out = collectPages(input);
    expect(out).toHaveLength(input.length);
  });

  it('sorts non-index slugs ascending lexicographically when there is no index', () => {
    const input = [src('pear'), src('apple'), src('mango'), src('banana')];
    const out = collectPages(input);
    expect(slugsOf(out)).toEqual(['apple', 'banana', 'mango', 'pear']);
  });

  it('keeps index first even when index is the last input element', () => {
    const input = [src('yak'), src('ant'), src('index')];
    const out = collectPages(input);
    expect(slugsOf(out)).toEqual(['index', 'ant', 'yak']);
  });

  it('produces identical output regardless of input order (two permutations of one set)', () => {
    const orderA = [src('index'), src('cat'), src('dog'), src('bird')];
    const orderB = [src('dog'), src('index'), src('bird'), src('cat')];
    expect(slugsOf(collectPages(orderA))).toEqual(slugsOf(collectPages(orderB)));
    expect(slugsOf(collectPages(orderA))).toEqual(['index', 'bird', 'cat', 'dog']);
  });

  it('does not mutate the caller input array (order and identity preserved)', () => {
    const a = src('mike');
    const b = src('index');
    const c = src('alpha');
    const input = [a, b, c];
    const snapshotOrder = [...input];
    collectPages(input);
    expect(input).toEqual(snapshotOrder); // same order
    expect(input[0]).toBe(a); // same element identities in place
    expect(input[1]).toBe(b);
    expect(input[2]).toBe(c);
  });

  it('handles a single source', () => {
    const input = [src('index')];
    const out = collectPages(input);
    expect(out).toHaveLength(1);
    expect(out[0]?.slug).toBe('index');
  });

  it('does not throw and returns [] for an empty input', () => {
    expect(() => collectPages([])).not.toThrow();
    expect(collectPages([])).toEqual([]);
  });

  it('lexicographic ordering distinguishes prefixes (e.g. "car" before "card")', () => {
    const input = [src('card'), src('index'), src('car')];
    const out = collectPages(input);
    expect(slugsOf(out)).toEqual(['index', 'car', 'card']);
  });
});
