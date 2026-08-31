import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { injectHead } from '../../scripts/site/analyticsInject.mjs';

const MARKER = '<!-- analytics:start -->';

// Text fragments guaranteed not to contain a '</head>' substring or the marker.
const safeFragment = fc
  .stringMatching(/^[a-zA-Z0-9 _.,:;!?<>/=-]*$/)
  .filter((s) => !s.includes('</head>') && !s.includes(MARKER));

// HTML containing exactly one '</head>'.
const singleHeadHtml = fc
  .tuple(safeFragment, safeFragment)
  .map(([before, after]) => `${before}</head>${after}`);

// A block that starts with the analytics start marker (and contains no </head>).
const markerBlock = safeFragment.map((tail) => `${MARKER}${tail}`);

describe('injectHead (property)', () => {
  it('is idempotent: injecting twice equals injecting once', () => {
    fc.assert(
      fc.property(singleHeadHtml, markerBlock, (html, block) => {
        const once = injectHead(html, block);
        const twice = injectHead(once, block);
        expect(twice).toBe(once);
      }),
    );
  });

  it('leaves the marker present exactly once after injection', () => {
    fc.assert(
      fc.property(singleHeadHtml, markerBlock, (html, block) => {
        // Precondition: source html has no marker yet.
        fc.pre(!html.includes(MARKER));
        const out = injectHead(html, block);
        expect(out.split(MARKER).length - 1).toBe(1);
      }),
    );
  });

  it('empty block leaves html unchanged', () => {
    fc.assert(
      fc.property(singleHeadHtml, (html) => {
        expect(injectHead(html, '')).toBe(html);
      }),
    );
  });

  it('always returns a string and never throws', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (html, block) => {
        let out: string | undefined;
        expect(() => {
          out = injectHead(html, block);
        }).not.toThrow();
        expect(typeof out).toBe('string');
      }),
    );
  });
});
