import { describe, it, expect } from 'vitest';
import { absoluteUrl } from '../../scripts/site/agentReadable.mjs';

// Black-box adversarial tests derived from the absoluteUrl spec ONLY.
// Contract: strip all trailing slash(es) from siteUrl, then concatenate path.

describe('absoluteUrl (adversarial)', () => {
  it('returns a string', () => {
    expect(typeof absoluteUrl('https://x.dev', '/')).toBe('string');
  });

  it('keeps the single slash from path when siteUrl has no trailing slash', () => {
    expect(absoluteUrl('https://x.dev', '/')).toBe('https://x.dev/');
  });

  it('strips one trailing slash from siteUrl before concatenating path', () => {
    expect(absoluteUrl('https://x.dev/', '/a')).toBe('https://x.dev/a');
  });

  it('strips all trailing slashes from siteUrl, keeping exactly one from path', () => {
    expect(absoluteUrl('https://x.dev///', '/a')).toBe('https://x.dev/a');
  });

  it('produces exactly one slash between origin and path (no double slash before path)', () => {
    const result = absoluteUrl('https://x.dev/', '/a');
    expect(result).toBe('https://x.dev/a');
    expect(result).not.toContain('.dev//');
  });

  it('ends with the path exactly once', () => {
    const path = '/a';
    const result = absoluteUrl('https://x.dev///', path);
    expect(result.endsWith(path)).toBe(true);
    // path appears exactly once at the very end.
    expect(result.lastIndexOf(path)).toBe(result.length - path.length);
    expect(result.indexOf(path)).toBe(result.length - path.length);
  });

  it('does not throw for ordinary string inputs', () => {
    expect(() => absoluteUrl('https://x.dev', '/deep/nested/path')).not.toThrow();
    expect(() => absoluteUrl('https://x.dev////', '/')).not.toThrow();
  });

  it('handles many trailing slashes on siteUrl for a deeper path', () => {
    expect(absoluteUrl('https://x.dev/////', '/blog/post')).toBe('https://x.dev/blog/post');
  });

  it('does not strip slashes from the path itself', () => {
    // Only trailing slashes of siteUrl are removed; the path is concatenated as-is.
    expect(absoluteUrl('https://x.dev', '/a/')).toBe('https://x.dev/a/');
  });
});
