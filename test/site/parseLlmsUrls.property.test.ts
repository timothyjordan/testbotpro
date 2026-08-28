import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { parseLlmsUrls } from '../../scripts/site/agentReadableCheck.mjs';

// Build distinct https URLs from simple, safe path segments so no two
// generated URLs collide and none contain characters that could break
// line-based parsing.
const segment = fc
  .stringMatching(/^[a-z][a-z0-9]{0,9}$/)
  .filter((s) => s.length > 0);

const distinctUrlArray = fc
  .uniqueArray(segment, { minLength: 0, maxLength: 12 })
  .map((segs) => segs.map((s) => `https://x.dev/${s}`));

describe('parseLlmsUrls (property)', () => {
  it('returns generated `- URL` list items in order with no dupes', () => {
    fc.assert(
      fc.property(distinctUrlArray, (urls) => {
        const doc = urls.map((u) => `- ${u}`).join('\n');
        expect(parseLlmsUrls(doc)).toEqual(urls);
      }),
    );
  });

  it('collapses duplicated `- URL` lines to first-seen order', () => {
    fc.assert(
      fc.property(distinctUrlArray, (urls) => {
        // Emit every URL twice; result must be the distinct URLs once each,
        // in first-seen order.
        const doc = urls.flatMap((u) => [`- ${u}`, `- ${u}`]).join('\n');
        expect(parseLlmsUrls(doc)).toEqual(urls);
      }),
    );
  });

  it('returns [] for a document containing no URLs', () => {
    const noUrlLine = fc
      .stringMatching(/^[a-zA-Z0-9 ]{0,40}$/)
      .filter((s) => !s.includes('http'));
    fc.assert(
      fc.property(fc.array(noUrlLine, { maxLength: 20 }), (lines) => {
        const doc = lines.join('\n');
        expect(parseLlmsUrls(doc)).toEqual([]);
      }),
    );
  });

  it('never throws and always returns an array of distinct strings', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const out = parseLlmsUrls(s);
        expect(Array.isArray(out)).toBe(true);
        expect(new Set(out).size).toBe(out.length);
        out.forEach((u) => expect(typeof u).toBe('string'));
      }),
    );
  });
});
