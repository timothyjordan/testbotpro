import vm from 'node:vm';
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

  describe('respects browser Do Not Track and Global Privacy Control', () => {
    function extractLoaderScript(html: string): string {
      const match = /<script>([\s\S]*?)<\/script>/.exec(html);
      if (!match) throw new Error('expected an executable loader <script> tag');
      return match[1]!;
    }

    function runLoader(env: {
      navigator: Record<string, unknown>;
      windowProps?: Record<string, unknown>;
    }): Record<string, unknown> {
      const html = analyticsBlock('G-PRIV123', 'window.__partytownLoaded = true;');
      const loaderJs = extractLoaderScript(html);
      const win: Record<string, unknown> = { ...(env.windowProps ?? {}) };
      const context = { window: win, navigator: env.navigator };
      vm.runInNewContext(loaderJs, context);
      return win;
    }

    it('loads Partytown when neither DNT nor GPC is enabled', () => {
      const win = runLoader({ navigator: { doNotTrack: '0', globalPrivacyControl: false } });
      expect(win.partytown).toEqual({ forward: ['dataLayer.push'] });
      expect(win.__partytownLoaded).toBe(true);
    });

    it('skips Partytown when navigator.doNotTrack is "1"', () => {
      const win = runLoader({ navigator: { doNotTrack: '1' } });
      expect(win.partytown).toBeUndefined();
      expect(win.__partytownLoaded).toBeUndefined();
    });

    it('skips Partytown when window.doNotTrack is "1"', () => {
      const win = runLoader({ navigator: {}, windowProps: { doNotTrack: '1' } });
      expect(win.partytown).toBeUndefined();
      expect(win.__partytownLoaded).toBeUndefined();
    });

    it('skips Partytown when navigator.globalPrivacyControl is true', () => {
      const win = runLoader({ navigator: { globalPrivacyControl: true } });
      expect(win.partytown).toBeUndefined();
      expect(win.__partytownLoaded).toBeUndefined();
    });

    it('produces syntactically valid JS when given a block-scoped const + IIFE snippet', () => {
      const realisticSnippet =
        "!(function(w){w.__ptInit=true;})(window);\nconst t={preserveBehavior:!1};!function(w){w.__ptDone=t.preserveBehavior;}(window);";
      const html = analyticsBlock('G-REAL123', realisticSnippet);
      const loaderJs = extractLoaderScript(html);
      expect(() => new vm.Script(loaderJs)).not.toThrow();
      const win: Record<string, unknown> = {};
      vm.runInNewContext(loaderJs, { window: win, navigator: {} });
      expect(win.__ptInit).toBe(true);
      expect(win.__ptDone).toBe(false);
    });
  });
});
