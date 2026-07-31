import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { robotsHasSitemap } from '../../scripts/site/agentReadableCheck.mjs';

// A line-safe URL value: non-empty, no newlines, no leading/trailing whitespace,
// and no ':' so we never accidentally form another directive header.
const urlValue = fc
  .string({ minLength: 1, maxLength: 40 })
  .map((s) => s.replace(/[\s:]/g, 'x'))
  .filter((s) => s.length > 0);

// Robots body lines that never contain a sitemap directive.
const nonSitemapLine = fc
  .string({ maxLength: 40 })
  .map((s) => s.replace(/[\r\n]/g, ' '))
  .filter((s) => !/sitemap\s*:/i.test(s));

const nonSitemapBody = fc
  .array(nonSitemapLine, { maxLength: 8 })
  .map((lines) => lines.join('\n'));

describe('robotsHasSitemap (property)', () => {
  it('prefixing any body with a valid Sitemap directive line yields true', () => {
    fc.assert(
      fc.property(urlValue, nonSitemapBody, (url, body) => {
        const robots = `Sitemap: ${url}\n${body}`;
        expect(robotsHasSitemap(robots)).toBe(true);
      }),
    );
  });

  it('a body with no line matching a sitemap directive yields false', () => {
    fc.assert(
      fc.property(nonSitemapBody, (body) => {
        expect(robotsHasSitemap(body)).toBe(false);
      }),
    );
  });

  it('always returns a boolean and never throws for arbitrary strings', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        expect(typeof robotsHasSitemap(s)).toBe('boolean');
      }),
    );
  });
});
