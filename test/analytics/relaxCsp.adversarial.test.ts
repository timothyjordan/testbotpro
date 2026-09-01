import { describe, it, expect } from 'vitest';
import { relaxCsp } from '../../scripts/site/analyticsInject.mjs';

/**
 * Parse a CSP string into a map of directive -> Set of sources.
 * Splits on ';' into directives; first token is the directive name,
 * the rest are sources.
 */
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

function expectRequiredSources(csp: string): void {
  const map = parseCsp(csp);
  for (const [directive, sources] of Object.entries(REQUIRED)) {
    expect(map.has(directive), `missing directive ${directive}`).toBe(true);
    const present = map.get(directive)!;
    for (const src of sources) {
      expect(
        present,
        `directive ${directive} should contain ${src}`,
      ).toContain(src);
    }
  }
}

describe('relaxCsp: adversarial', () => {
  it('returns a string', () => {
    expect(typeof relaxCsp('')).toBe('string');
  });

  it('adds all required directives and sources to an empty CSP', () => {
    expectRequiredSources(relaxCsp(''));
  });

  it('adds all required directives and sources to a whitespace-only CSP', () => {
    expectRequiredSources(relaxCsp('   '));
  });

  it('adds all required directives when the input has an unrelated directive', () => {
    const out = relaxCsp("default-src 'self'");
    expectRequiredSources(out);
  });

  it("preserves a pre-existing default-src 'self'", () => {
    const out = relaxCsp("default-src 'self'; script-src 'self'");
    const map = parseCsp(out);
    expect(map.has('default-src')).toBe(true);
    expect(map.get('default-src')).toContain("'self'");
  });

  it("preserves a pre-existing 'self' in script-src while adding the required sources", () => {
    const out = relaxCsp("default-src 'self'; script-src 'self'");
    const map = parseCsp(out);
    expect(map.has('script-src')).toBe(true);
    const scriptSrc = map.get('script-src')!;
    expect(scriptSrc).toContain("'self'");
    expect(scriptSrc).toContain("'unsafe-inline'");
    expect(scriptSrc).toContain('https://www.googletagmanager.com');
  });

  it('preserves an unrelated source already present in a required directive', () => {
    const out = relaxCsp("img-src https://example.com");
    const map = parseCsp(out);
    const imgSrc = map.get('img-src')!;
    expect(imgSrc).toContain('https://example.com');
    expect(imgSrc).toContain('https://www.google-analytics.com');
  });

  it('does not duplicate a source already present in a directive', () => {
    const out = relaxCsp("script-src 'unsafe-inline'");
    const map = parseCsp(out);
    const scriptSrc = map.get('script-src')!;
    const count = scriptSrc.filter((s) => s === "'unsafe-inline'").length;
    expect(count).toBe(1);
  });

  it('does not throw on an already-relaxed CSP and keeps required sources', () => {
    const relaxedOnce = relaxCsp('');
    expect(() => relaxCsp(relaxedOnce)).not.toThrow();
    expectRequiredSources(relaxCsp(relaxedOnce));
  });

  it('is idempotent per directive: relaxing twice adds no duplicate sources', () => {
    const once = relaxCsp("default-src 'self'; script-src 'self'");
    const twice = relaxCsp(once);
    const onceMap = parseCsp(once);
    const twiceMap = parseCsp(twice);
    // Same directive set.
    expect(new Set(twiceMap.keys())).toEqual(new Set(onceMap.keys()));
    // No duplicate sources within any directive after a second pass, and the
    // multiset of sources per directive is unchanged.
    for (const [directive, sources] of twiceMap.entries()) {
      const unique = new Set(sources);
      expect(
        sources.length,
        `directive ${directive} has duplicate sources`,
      ).toBe(unique.size);
      const onceSources = onceMap.get(directive)!;
      expect(
        [...sources].sort(),
        `directive ${directive} changed on second pass`,
      ).toEqual([...onceSources].sort());
    }
  });

  it('keeps required sources when a required directive already has some of them', () => {
    const out = relaxCsp("connect-src 'self' https://www.google-analytics.com");
    const map = parseCsp(out);
    const connectSrc = map.get('connect-src')!;
    for (const src of REQUIRED['connect-src']!) {
      expect(connectSrc).toContain(src);
    }
    // No duplicates from the ones already present.
    expect(
      connectSrc.filter((s) => s === "'self'").length,
    ).toBe(1);
    expect(
      connectSrc.filter((s) => s === 'https://www.google-analytics.com').length,
    ).toBe(1);
  });
});
