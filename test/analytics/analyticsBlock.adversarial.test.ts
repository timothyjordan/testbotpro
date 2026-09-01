import { describe, it, expect } from 'vitest';
import { analyticsBlock } from '../../scripts/site/analyticsInject.mjs';

const START = '<!-- analytics:start -->';
const END = '<!-- analytics:end -->';

describe('analyticsBlock (adversarial)', () => {
  describe('invalid gaId returns ""', () => {
    const invalid = ['', 'bad id', 'a'.repeat(41)];
    for (const id of invalid) {
      it(`returns "" for invalid gaId ${JSON.stringify(id)}`, () => {
        expect(analyticsBlock(id, 'console.log("snippet");')).toBe('');
      });
    }

    it('does not throw for invalid ids and always returns a string', () => {
      for (const id of invalid) {
        let result: unknown;
        expect(() => {
          result = analyticsBlock(id, 'x');
        }).not.toThrow();
        expect(typeof result).toBe('string');
      }
    });
  });

  describe('valid gaId produces the head block', () => {
    const gaId = 'G-ABC123';
    const snippetJs = 'window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}';
    const out = analyticsBlock(gaId, snippetJs);

    it('returns a non-empty string', () => {
      expect(typeof out).toBe('string');
      expect(out.length).toBeGreaterThan(0);
    });

    it('starts with the start marker', () => {
      expect(out.startsWith(START)).toBe(true);
    });

    it('ends with the end marker', () => {
      expect(out.endsWith(END)).toBe(true);
    });

    it('contains a window.partytown config script', () => {
      expect(out).toContain('window.partytown');
    });

    it('includes the provided snippetJs', () => {
      expect(out).toContain(snippetJs);
    });

    it('uses type="text/partytown" for the gtag script', () => {
      expect(out).toContain('type="text/partytown"');
    });

    it('loads gtag/js with the gaId in the src', () => {
      expect(out).toContain(`gtag/js?id=${gaId}`);
    });

    it("references the gaId in a gtag('config', ...) call", () => {
      expect(out).toContain(`gtag('config', '${gaId}')`);
    });

    it('does not throw for a valid id', () => {
      expect(() => analyticsBlock(gaId, snippetJs)).not.toThrow();
    });
  });
});
