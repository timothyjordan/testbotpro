import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { findExternalRefs } from '../../scripts/site/agentReadableCheck.mjs';

const HOSTS = ['testbotpro.dev'];

// A path segment that is safe to embed in URLs/attributes without introducing
// quotes, whitespace, angle brackets, or delimiters that would break parsing.
const segment = fc
  .stringMatching(/^[a-z0-9]+$/)
  .filter((s) => s.length > 0 && s.length <= 12);

const offHost = fc.tuple(segment, segment).map(
  ([sub, path]) => `https://${sub}.example.com/${path}.js`,
);

describe('findExternalRefs — properties', () => {
  it('always returns an array with no duplicate entries', () => {
    fc.assert(
      fc.property(fc.array(offHost, { maxLength: 6 }), (urls) => {
        const html = urls.map((u) => `<script src="${u}"></script>`).join('\n');
        const out = findExternalRefs(html, HOSTS);
        expect(Array.isArray(out)).toBe(true);
        expect(new Set(out).size).toBe(out.length);
      }),
    );
  });

  it('a same-origin or relative-only document yields []', () => {
    const relative = fc.tuple(segment, segment).map(([a, b]) => `/${a}/${b}.js`);
    const sameOrigin = fc
      .tuple(segment, segment)
      .map(([a, b]) => `https://testbotpro.dev/${a}/${b}.js`);
    fc.assert(
      fc.property(
        fc.array(fc.oneof(relative, sameOrigin), { maxLength: 6 }),
        (urls) => {
          const html = urls.map((u) => `<script src="${u}"></script>`).join('\n');
          expect(findExternalRefs(html, HOSTS)).toEqual([]);
        },
      ),
    );
  });

  it('an off-host <script src> always appears in the result', () => {
    fc.assert(
      fc.property(offHost, (url) => {
        const html = `<script src="${url}"></script>`;
        expect(findExternalRefs(html, HOSTS)).toContain(url);
      }),
    );
  });

  it('a plain off-host <a href> hyperlink never appears in the result', () => {
    fc.assert(
      fc.property(offHost, (url) => {
        const html = `<a href="${url}">link</a>`;
        expect(findExternalRefs(html, HOSTS)).not.toContain(url);
      }),
    );
  });

  it('de-duplicates: repeating the same off-host script yields a single entry for it', () => {
    fc.assert(
      fc.property(offHost, fc.integer({ min: 2, max: 5 }), (url, n) => {
        const html = Array.from({ length: n }, () => `<script src="${url}"></script>`).join('\n');
        const out = findExternalRefs(html, HOSTS);
        expect(out.filter((u) => u === url)).toEqual([url]);
      }),
    );
  });
});
