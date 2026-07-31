import { describe, it, expect } from 'vitest';
import { missingRefs } from '../../scripts/site/agentReadableCheck.mjs';

// Black-box adversarial tests derived ONLY from the spec + facade:
//   missingRefs(text: string, expected: string[]): string[]
//   Returns the elements of `expected` NOT present as a substring of `text`,
//   in their original order. [] when all present.

describe('missingRefs (adversarial)', () => {
  it('returns absent expected strings, preserving original order (some present, some absent)', () => {
    const text = 'the quick brown fox';
    // present: 'quick', 'fox'; absent: 'lazy', 'zebra'
    const expected = ['zebra', 'quick', 'lazy', 'fox'];
    expect(missingRefs(text, expected)).toEqual(['zebra', 'lazy']);
  });

  it('returns [] when every expected string is present as a substring', () => {
    const text = 'alpha beta gamma delta';
    const expected = ['alpha', 'gamma', 'delta', 'beta'];
    expect(missingRefs(text, expected)).toEqual([]);
  });

  it('returns exactly `expected` (order preserved) when none are present', () => {
    const text = 'nothing here matches';
    const expected = ['foo', 'bar', 'baz'];
    expect(missingRefs(text, expected)).toEqual(['foo', 'bar', 'baz']);
  });

  it('treats an expected string that is a substring of text as present (substring semantics)', () => {
    const text = 'https://example.com/page';
    // 'example.com' is a substring -> present; 'other.com' -> absent
    expect(missingRefs(text, ['example.com', 'other.com'])).toEqual(['other.com']);
  });

  it('counts a partial-word substring as present, not requiring a full-word match', () => {
    const text = 'unbelievable';
    // 'believ' is a substring even though it is not a standalone word
    expect(missingRefs(text, ['believ', 'xyz'])).toEqual(['xyz']);
  });

  it('returns [] for an empty expected list', () => {
    expect(missingRefs('any text at all', [])).toEqual([]);
    expect(missingRefs('', [])).toEqual([]);
  });

  it('reports everything missing when text is empty and expected are non-empty', () => {
    expect(missingRefs('', ['a', 'bb', 'ccc'])).toEqual(['a', 'bb', 'ccc']);
  });

  it('treats an empty-string expected element as present (empty string is a substring of anything)', () => {
    // '' is a substring of every string, including '' itself.
    expect(missingRefs('hello', ['', 'world'])).toEqual(['world']);
    expect(missingRefs('', [''])).toEqual([]);
  });

  it('preserves duplicates in expected: each occurrence is judged independently', () => {
    const text = 'has apple';
    const expected = ['apple', 'pear', 'apple', 'pear'];
    // both 'apple' present, both 'pear' absent; order preserved
    expect(missingRefs(text, expected)).toEqual(['pear', 'pear']);
  });

  it('does substring matching, not equality: expected longer than a matching fragment is absent', () => {
    const text = 'cat';
    // 'cat' present (equal); 'category' is NOT a substring of 'cat' -> absent
    expect(missingRefs(text, ['cat', 'category'])).toEqual(['category']);
  });

  it('is case-sensitive for substring matching', () => {
    const text = 'Hello World';
    // 'hello' (lowercase) is not a substring of 'Hello World'
    expect(missingRefs(text, ['Hello', 'hello'])).toEqual(['hello']);
  });

  it('does not throw and returns a subset of expected', () => {
    const text = 'x y z';
    const expected = ['x', 'q', 'y', 'w'];
    const result = missingRefs(text, expected);
    expect(Array.isArray(result)).toBe(true);
    for (const r of result) {
      expect(expected).toContain(r);
    }
    expect(result).toEqual(['q', 'w']);
  });

  it('does not mutate the input expected array', () => {
    const expected = ['b', 'a'];
    const copy = [...expected];
    missingRefs('a', expected);
    expect(expected).toEqual(copy);
  });
});
