import { describe, it, expect } from 'vitest';
import { injectHead } from '../../scripts/site/analyticsInject.mjs';

const MARKER = '<!-- analytics:start -->';
const block = `${MARKER}<script>/* analytics */</script>`;

describe('injectHead (adversarial)', () => {
  it('inserts the block immediately before the first </head> in a normal doc', () => {
    const html = '<html><head><title>t</title></head><body>hi</body></html>';
    const out = injectHead(html, block);

    expect(typeof out).toBe('string');
    // Block appears in output.
    expect(out).toContain(block);
    // Block appears before </head>.
    const blockIdx = out.indexOf(block);
    const headCloseIdx = out.indexOf('</head>');
    expect(blockIdx).toBeGreaterThanOrEqual(0);
    expect(headCloseIdx).toBeGreaterThanOrEqual(0);
    expect(blockIdx).toBeLessThan(headCloseIdx);
    // The block sits immediately before the first </head>.
    expect(out).toContain(`${block}</head>`);
    // Everything outside the insertion is preserved.
    expect(out.replace(block, '')).toBe(html);
  });

  it('returns html unchanged when block is empty', () => {
    const html = '<html><head></head><body></body></html>';
    expect(injectHead(html, '')).toBe(html);
  });

  it('returns html unchanged when there is no </head>', () => {
    const html = '<html><body>no head close here</body></html>';
    expect(injectHead(html, block)).toBe(html);
  });

  it('returns html unchanged (no duplication) when the start marker is already present', () => {
    const html = `<html><head>${MARKER}<script>old</script></head><body></body></html>`;
    const out = injectHead(html, block);

    expect(out).toBe(html);
    // Marker not duplicated.
    expect(out.split(MARKER).length - 1).toBe(1);
  });

  it('is idempotent for a marker-prefixed block', () => {
    const html = '<html><head><title>t</title></head><body></body></html>';
    const once = injectHead(html, block);
    const twice = injectHead(once, block);

    expect(twice).toBe(once);
    // Marker present exactly once.
    expect(twice.split(MARKER).length - 1).toBe(1);
  });

  it('inserts before the FIRST </head> when several appear', () => {
    const html = '<head>a</head><head>b</head>';
    const out = injectHead(html, block);
    expect(out).toBe(`<head>a${block}</head><head>b</head>`);
  });

  it('does not throw on edge-shaped inputs and always returns a string', () => {
    const cases: Array<[string, string]> = [
      ['', block],
      ['</head>', block],
      ['<head></head>', ''],
      ['plain text', block],
    ];
    for (const [html, b] of cases) {
      expect(() => injectHead(html, b)).not.toThrow();
      expect(typeof injectHead(html, b)).toBe('string');
    }
  });
});
