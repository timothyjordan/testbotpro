import { describe, expect, it } from 'vitest';
import { relaxCsp } from '../../scripts/site/analyticsInject.mjs';

const REQUIRED_SOURCES = {
  'script-src': ["'self'", 'https://www.googletagmanager.com'],
  'connect-src': [
    "'self'",
    'https://*.google-analytics.com',
    'https://*.analytics.google.com',
    'https://analytics.google.com',
    'https://*.googletagmanager.com',
  ],
  'img-src': [
    "'self'",
    'https://*.google-analytics.com',
    'https://*.googletagmanager.com',
  ],
} as const;

interface ParsedDirective {
  name: string;
  rawName: string;
  sources: string[];
}

function parseDirectives(csp: string): ParsedDirective[] {
  return csp
    .split(';')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0)
    .map((segment) => {
      const tokens = segment.split(/\s+/);
      const rawName = tokens[0]!;
      return {
        name: rawName.toLowerCase(),
        rawName,
        sources: tokens.slice(1),
      };
    });
}

function getDirectiveMap(csp: string): Map<string, string[]> {
  const entries = parseDirectives(csp);
  const map = new Map<string, string[]>();
  for (const entry of entries) {
    // Assert no duplicate directives were emitted for the same directive name
    expect(
      map.has(entry.name),
      `duplicate directive "${entry.name}" in CSP: ${csp}`,
    ).toBe(false);
    map.set(entry.name, entry.sources);
  }
  return map;
}

function assertHasAllRequiredGa4Directives(csp: string): Map<string, string[]> {
  const directives = getDirectiveMap(csp);
  for (const [directiveName, requiredSources] of Object.entries(REQUIRED_SOURCES)) {
    const sources = directives.get(directiveName);
    expect(sources, `missing directive "${directiveName}" in CSP: ${csp}`).toBeDefined();
    for (const src of requiredSources) {
      expect(
        sources,
        `directive "${directiveName}" missing required source "${src}" in CSP: ${csp}`,
      ).toContain(src);
    }
    expect(
      new Set(sources).size,
      `directive "${directiveName}" contains duplicate sources: ${JSON.stringify(sources)}`,
    ).toBe(sources!.length);
  }
  return directives;
}

function assertNoForbiddenAdditions(csp: string): void {
  const directives = getDirectiveMap(csp);
  const scriptSrc = directives.get('script-src') ?? [];
  expect(scriptSrc).not.toContain("'unsafe-inline'");
  expect(scriptSrc).not.toContain("'unsafe-eval'");
  expect(directives.has('worker-src')).toBe(false);
  for (const [name, sources] of directives.entries()) {
    expect(
      sources,
      `directive "${name}" must not have "blob:" added`,
    ).not.toContain('blob:');
  }
}

describe('relaxCsp', () => {
  describe('required GA4 directives and sources', () => {
    it('adds script-src, connect-src, and img-src with all required sources when absent', () => {
      const result = relaxCsp("default-src 'self'");
      expect(typeof result).toBe('string');

      const directives = assertHasAllRequiredGa4Directives(result);
      expect(directives.get('default-src')).toEqual(["'self'"]);
      assertNoForbiddenAdditions(result);
    });

    it('adds all required directives and sources for an empty CSP string', () => {
      const result = relaxCsp('');
      expect(typeof result).toBe('string');

      assertHasAllRequiredGa4Directives(result);
      assertNoForbiddenAdditions(result);
    });

    it('adds missing directives while augmenting directives already present', () => {
      const result = relaxCsp("default-src 'none'; script-src https://cdn.example.com");
      const directives = assertHasAllRequiredGa4Directives(result);

      expect(directives.get('default-src')).toEqual(["'none'"]);
      expect(directives.get('script-src')).toContain('https://cdn.example.com');
      assertNoForbiddenAdditions(result);
    });

    it('includes both https://*.analytics.google.com and https://analytics.google.com in connect-src even when one is already present', () => {
      const withWildcardOnly = relaxCsp('connect-src https://*.analytics.google.com');
      const wildcardDirectives = assertHasAllRequiredGa4Directives(withWildcardOnly);
      expect(wildcardDirectives.get('connect-src')).toContain('https://analytics.google.com');
      expect(wildcardDirectives.get('connect-src')).toContain('https://*.analytics.google.com');

      const withApexOnly = relaxCsp('connect-src https://analytics.google.com');
      const apexDirectives = assertHasAllRequiredGa4Directives(withApexOnly);
      expect(apexDirectives.get('connect-src')).toContain('https://analytics.google.com');
      expect(apexDirectives.get('connect-src')).toContain('https://*.analytics.google.com');
    });

    it('does not confuse substring-matching hosts with exact required sources', () => {
      const input = [
        "script-src 'self-hosted' https://www.googletagmanager.com.evil.example https://www.googletagmanager.com/gtag/js",
        'connect-src https://*.google-analytics.com.evil.example https://analytics.google.com.evil.example https://*.googletagmanager.com.evil.example',
        'img-src https://*.google-analytics.com.evil.example https://*.googletagmanager.com.evil.example',
      ].join('; ');

      const result = relaxCsp(input);
      const directives = assertHasAllRequiredGa4Directives(result);

      expect(directives.get('script-src')).toContain("'self-hosted'");
      expect(directives.get('script-src')).toContain('https://www.googletagmanager.com.evil.example');
      expect(directives.get('script-src')).toContain('https://www.googletagmanager.com/gtag/js');
      expect(directives.get('connect-src')).toContain('https://*.google-analytics.com.evil.example');
      expect(directives.get('img-src')).toContain('https://*.google-analytics.com.evil.example');
      assertNoForbiddenAdditions(result);
    });
  });

  describe('preserving existing directives and sources', () => {
    it('preserves unrelated directives, valueless directives, nonces, hashes, and schemes', () => {
      const input = [
        "default-src 'none'",
        "script-src 'self' 'nonce-abc123==' 'sha256-xyz+123=' https://cdn.example.com:8443/app/",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: https://images.example.com",
        "connect-src 'self' wss://ws.example.com https://api.example.com",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "object-src 'none'",
        'upgrade-insecure-requests',
        'block-all-mixed-content',
        'report-uri /csp-violation',
      ].join('; ');

      const result = relaxCsp(input);
      const directives = assertHasAllRequiredGa4Directives(result);

      expect(directives.get('default-src')).toEqual(["'none'"]);
      expect(directives.get('script-src')).toContain("'nonce-abc123=='");
      expect(directives.get('script-src')).toContain("'sha256-xyz+123='");
      expect(directives.get('script-src')).toContain('https://cdn.example.com:8443/app/');
      expect(directives.get('style-src')).toEqual([
        "'self'",
        "'unsafe-inline'",
        'https://fonts.googleapis.com',
      ]);
      expect(directives.get('font-src')).toEqual([
        "'self'",
        'https://fonts.gstatic.com',
        'data:',
      ]);
      expect(directives.get('img-src')).toContain('data:');
      expect(directives.get('img-src')).toContain('https://images.example.com');
      expect(directives.get('connect-src')).toContain('wss://ws.example.com');
      expect(directives.get('connect-src')).toContain('https://api.example.com');
      expect(directives.get('frame-ancestors')).toEqual(["'none'"]);
      expect(directives.get('base-uri')).toEqual(["'self'"]);
      expect(directives.get('form-action')).toEqual(["'self'"]);
      expect(directives.get('object-src')).toEqual(["'none'"]);
      expect(directives.get('upgrade-insecure-requests')).toEqual([]);
      expect(directives.get('block-all-mixed-content')).toEqual([]);
      expect(directives.get('report-uri')).toEqual(['/csp-violation']);

      // Must still not add unsafe-inline to script-src even though style-src has it
      assertNoForbiddenAdditions(result);
    });

    it('does not confuse script-src-elem or script-src-attr with script-src', () => {
      const input = "default-src 'self'; script-src-elem 'self' https://elem.example.com; script-src-attr 'none'";
      const result = relaxCsp(input);
      const directives = assertHasAllRequiredGa4Directives(result);

      expect(directives.get('script-src-elem')).toEqual(["'self'", 'https://elem.example.com']);
      expect(directives.get('script-src-attr')).toEqual(["'none'"]);
      assertNoForbiddenAdditions(result);
    });

    it('preserves unsafe-inline, unsafe-eval, worker-src, and blob: when already present in the input', () => {
      const input = [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
        "worker-src 'self' blob:",
        "img-src 'self' blob:",
      ].join('; ');

      const result = relaxCsp(input);
      const directives = assertHasAllRequiredGa4Directives(result);

      expect(directives.get('script-src')).toContain("'unsafe-inline'");
      expect(directives.get('script-src')).toContain("'unsafe-eval'");
      expect(directives.get('worker-src')).toEqual(["'self'", 'blob:']);
      expect(directives.get('img-src')).toContain('blob:');
      // Must not leak blob: into directives that did not have it
      expect(directives.get('script-src')).not.toContain('blob:');
      expect(directives.get('connect-src')).not.toContain('blob:');
    });
  });

  describe('negative requirements (must not)', () => {
    it('must not add unsafe-inline or unsafe-eval to script-src when absent', () => {
      const inputs = [
        '',
        "default-src 'self'",
        "script-src 'self'",
        "default-src 'self'; style-src 'self' 'unsafe-inline'",
        "default-src 'self' 'unsafe-inline' 'unsafe-eval'",
      ];

      for (const input of inputs) {
        const result = relaxCsp(input);
        const directives = assertHasAllRequiredGa4Directives(result);
        expect(
          directives.get('script-src'),
          `input "${input}" must not gain 'unsafe-inline' in script-src`,
        ).not.toContain("'unsafe-inline'");
        expect(
          directives.get('script-src'),
          `input "${input}" must not gain 'unsafe-eval' in script-src`,
        ).not.toContain("'unsafe-eval'");
      }
    });

    it('must not add worker-src directive or blob: source when absent', () => {
      const inputs = [
        '',
        "default-src 'self'",
        "script-src 'self'; connect-src 'self'; img-src 'self'",
        "default-src 'none'; child-src 'self'",
      ];

      for (const input of inputs) {
        const result = relaxCsp(input);
        assertHasAllRequiredGa4Directives(result);
        assertNoForbiddenAdditions(result);
      }
    });

    it('must not add blob: to script-src or connect-src even if img-src already has blob:', () => {
      const result = relaxCsp("default-src 'self'; img-src 'self' blob:");
      const directives = assertHasAllRequiredGa4Directives(result);

      expect(directives.has('worker-src')).toBe(false);
      expect(directives.get('img-src')).toContain('blob:');
      expect(directives.get('script-src')).not.toContain('blob:');
      expect(directives.get('connect-src')).not.toContain('blob:');
    });
  });

  describe('deduplication and idempotency', () => {
    it('does not duplicate sources that are already present in directives', () => {
      const input = [
        "script-src 'self' https://www.googletagmanager.com https://cdn.example.com",
        "connect-src 'self' https://analytics.google.com https://*.google-analytics.com",
        "img-src 'self' https://*.googletagmanager.com data:",
      ].join('; ');

      const result = relaxCsp(input);
      const directives = assertHasAllRequiredGa4Directives(result);

      for (const [name, sources] of directives.entries()) {
        const counts = new Map<string, number>();
        for (const src of sources) {
          counts.set(src, (counts.get(src) ?? 0) + 1);
        }
        for (const [src, count] of counts.entries()) {
          expect(count, `source "${src}" duplicated in "${name}"`).toBe(1);
        }
      }
    });

    it('is idempotent per directive when called repeatedly on an already-relaxed CSP', () => {
      const inputs = [
        '',
        "default-src 'self'",
        "default-src 'none'; script-src 'self' https://example.com; style-src 'self' 'unsafe-inline'; upgrade-insecure-requests",
      ];

      for (const input of inputs) {
        const once = relaxCsp(input);
        const twice = relaxCsp(once);
        const thrice = relaxCsp(twice);

        const d1 = assertHasAllRequiredGa4Directives(once);
        const d2 = assertHasAllRequiredGa4Directives(twice);
        const d3 = assertHasAllRequiredGa4Directives(thrice);

        expect(Array.from(d2.keys()).sort()).toEqual(Array.from(d1.keys()).sort());
        expect(Array.from(d3.keys()).sort()).toEqual(Array.from(d1.keys()).sort());

        for (const [name, sources1] of d1.entries()) {
          expect(d2.get(name)?.slice().sort()).toEqual(sources1.slice().sort());
          expect(d3.get(name)?.slice().sort()).toEqual(sources1.slice().sort());
        }
      }
    });

    it('does not add duplicate sources to a pre-relaxed CSP with sources in arbitrary order', () => {
      const preRelaxed = [
        "img-src https://*.googletagmanager.com data: 'self' https://*.google-analytics.com",
        "connect-src https://*.googletagmanager.com https://analytics.google.com 'self' https://*.analytics.google.com https://*.google-analytics.com",
        "script-src https://www.googletagmanager.com 'self'",
      ].join('; ');

      const result = relaxCsp(preRelaxed);
      const directives = assertHasAllRequiredGa4Directives(result);

      expect(directives.get('script-src')).toHaveLength(2);
      expect(directives.get('connect-src')).toHaveLength(5);
      expect(directives.get('img-src')).toHaveLength(4);
      assertNoForbiddenAdditions(result);
    });
  });

  describe('boundary and malformed CSP formatting inputs', () => {
    it('handles whitespace-only and semicolon-only inputs without throwing', () => {
      for (const input of ['   ', '\t\n  ', ';', ';;;', ' ; ; ']) {
        expect(() => relaxCsp(input)).not.toThrow();
        const result = relaxCsp(input);
        expect(typeof result).toBe('string');
        assertHasAllRequiredGa4Directives(result);
        assertNoForbiddenAdditions(result);
      }
    });

    it('handles trailing semicolons, leading semicolons, duplicate semicolons, and tight or excessive whitespace', () => {
      const input =
        " ;  default-src   'self';;script-src\t'self'\nhttps://cdn.example.com;  img-src   data: ; ";
      const result = relaxCsp(input);
      const directives = assertHasAllRequiredGa4Directives(result);

      expect(directives.get('default-src')).toEqual(["'self'"]);
      expect(directives.get('script-src')).toContain('https://cdn.example.com');
      expect(directives.get('img-src')).toContain('data:');
      assertNoForbiddenAdditions(result);
    });

    it('handles directives present with empty source lists', () => {
      const input = "default-src 'self'; script-src; connect-src ; img-src";
      const result = relaxCsp(input);
      const directives = assertHasAllRequiredGa4Directives(result);

      expect(directives.get('default-src')).toEqual(["'self'"]);
      assertNoForbiddenAdditions(result);
    });

    it('treats directive names case-insensitively per CSP syntax without creating duplicate directives', () => {
      const input =
        "DEFAULT-SRC 'self'; SCRIPT-SRC 'self' https://cdn.example.com; Connect-Src https://api.example.com; Img-Src data:";
      const result = relaxCsp(input);
      const directives = assertHasAllRequiredGa4Directives(result);

      expect(directives.get('default-src')).toEqual(["'self'"]);
      expect(directives.get('script-src')).toContain('https://cdn.example.com');
      expect(directives.get('connect-src')).toContain('https://api.example.com');
      expect(directives.get('img-src')).toContain('data:');
      assertNoForbiddenAdditions(result);
    });
  });
});
