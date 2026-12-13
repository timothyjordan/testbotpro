import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..');
const SITE_DIR = join(ROOT, 'site');

const HEADERS_TEXT = readFileSync(join(SITE_DIR, '_headers'), 'utf8');
const FONTS_CSS = readFileSync(join(SITE_DIR, 'assets', 'fonts', 'fonts.css'), 'utf8');
const STYLES_CSS = readFileSync(join(SITE_DIR, 'styles.css'), 'utf8');
const SITE_CSS = readFileSync(join(SITE_DIR, 'site.css'), 'utf8');
const MAIN_JS = readFileSync(join(SITE_DIR, 'main.js'), 'utf8');
const HTML_FILES = readdirSync(SITE_DIR)
  .filter((f) => f.endsWith('.html'))
  .sort();

interface HeaderRule {
  pattern: string;
  headers: Record<string, string>;
}

function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  let current: HeaderRule | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (!raw.startsWith(' ') && !raw.startsWith('\t')) {
      current = { pattern: trimmed, headers: {} };
      rules.push(current);
    } else if (current) {
      const idx = trimmed.indexOf(':');
      if (idx !== -1) {
        current.headers[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
      }
    }
  }
  return rules;
}

function matchesHeaderPattern(pattern: string, pathname: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(pathname);
}

describe('site render stability and anti-FOUC/reflow invariants (TJ-2316)', () => {
  it('sets mutually exclusive Cache-Control headers for static assets without caching HTML pages', () => {
    const rules = parseHeaders(HEADERS_TEXT);
    const cacheRules = rules.filter((r) => 'Cache-Control' in r.headers);

    // HTML routes must not match any Cache-Control override so Cloudflare keeps default revalidation.
    for (const htmlRoute of ['/', '/getting-started', '/how-it-works']) {
      const matched = cacheRules.filter((r) => matchesHeaderPattern(r.pattern, htmlRoute));
      expect(matched, `${htmlRoute} should not override Cache-Control`).toHaveLength(0);
    }

    // Self-hosted woff2 fonts must be immutable for 1 year and match exactly one Cache-Control rule.
    for (const font of [
      '/assets/fonts/chakra-petch-600.woff2',
      '/assets/fonts/chakra-petch-700.woff2',
      '/assets/fonts/hanken-grotesk.woff2',
      '/assets/fonts/jetbrains-mono.woff2',
    ]) {
      const matched = cacheRules.filter((r) => matchesHeaderPattern(r.pattern, font));
      expect(matched, `${font} should match exactly one Cache-Control rule`).toHaveLength(1);
      expect(matched[0]!.headers['Cache-Control']).toBe('public, max-age=31536000, immutable');
    }

    // Stylesheets, scripts, and images must cache across page switches with a single matching rule.
    for (const asset of [
      '/assets/fonts/fonts.css',
      '/styles.css',
      '/site.css',
      '/main.js',
      '/scene.js',
      '/analytics.js',
      '/assets/emblem-2.svg',
      '/assets/background.webp',
      '/assets/og-banner.png',
    ]) {
      const matched = cacheRules.filter((r) => matchesHeaderPattern(r.pattern, asset));
      expect(matched, `${asset} should match exactly one Cache-Control rule`).toHaveLength(1);
      const cc = matched[0]!.headers['Cache-Control']!;
      expect(cc).toMatch(/public/);
      expect(cc).toMatch(/max-age=[1-9]\d*/);
      expect(cc).toMatch(/stale-while-revalidate=[1-9]\d*/);
    }

    // Security CSP on /* stays strict (no unsafe-inline in script-src).
    const globalRule = rules.find((r) => r.pattern === '/*');
    expect(globalRule?.headers['Content-Security-Policy']).toMatch(/script-src 'self'/);
    expect(globalRule?.headers['Content-Security-Policy']).not.toMatch(
      /script-src[^;]*unsafe-inline/,
    );
  });

  it('uses font-display: fallback and defines metric-matched fallback @font-face rules', () => {
    const primaryBlocks = [...FONTS_CSS.matchAll(/@font-face\s*\{[^}]*format\("woff2"\)[^}]*\}/g)];
    expect(primaryBlocks).toHaveLength(4);
    for (const block of primaryBlocks) {
      expect(block[0]).toMatch(/font-display:\s*fallback;/);
      expect(block[0]).not.toMatch(/font-display:\s*swap;/);
    }

    for (const fallbackFamily of [
      'Chakra Petch Fallback',
      'Hanken Grotesk Fallback',
      'JetBrains Mono Fallback',
    ]) {
      const re = new RegExp(
        `@font-face\\s*\\{[^}]*font-family:\\s*"${fallbackFamily}"[^}]*\\}`,
        'g',
      );
      const matches = [...FONTS_CSS.matchAll(re)];
      expect(
        matches.length,
        `${fallbackFamily} should have @font-face block(s)`,
      ).toBeGreaterThanOrEqual(1);
      for (const m of matches) {
        expect(m[0]).toMatch(/size-adjust:\s*\d+(?:\.\d+)?%;/);
        expect(m[0]).toMatch(/ascent-override:\s*\d+(?:\.\d+)?%;/);
        expect(m[0]).toMatch(/descent-override:\s*\d+(?:\.\d+)?%;/);
        expect(m[0]).toMatch(/line-gap-override:\s*0%;/);
      }
    }

    expect(STYLES_CSS).toMatch(/--font-display:\s*"Chakra Petch",\s*"Chakra Petch Fallback"/);
    expect(STYLES_CSS).toMatch(/--font-body:\s*"Hanken Grotesk",\s*"Hanken Grotesk Fallback"/);
    expect(STYLES_CSS).toMatch(/--font-mono:\s*"JetBrains Mono",\s*"JetBrains Mono Fallback"/);
    expect(STYLES_CSS).toMatch(/html\s*\{[^}]*scrollbar-gutter:\s*stable;/);
  });

  it('preloads all 4 woff2 fonts, declares dark canvas hints, and sizes navbar emblem on every HTML page', () => {
    expect(HTML_FILES.length).toBeGreaterThanOrEqual(3);
    const expectedFonts = [
      '/assets/fonts/chakra-petch-700.woff2',
      '/assets/fonts/chakra-petch-600.woff2',
      '/assets/fonts/hanken-grotesk.woff2',
      '/assets/fonts/jetbrains-mono.woff2',
    ];

    for (const file of HTML_FILES) {
      const html = readFileSync(join(SITE_DIR, file), 'utf8');
      expect(html, `${file}: dark color-scheme meta`).toMatch(
        /<meta\s+name="color-scheme"\s+content="dark">/i,
      );
      expect(html, `${file}: dark theme-color meta`).toMatch(
        /<meta\s+name="theme-color"\s+content="#120a26">/i,
      );
      expect(html, `${file}: inline dark background style`).toMatch(
        /<style>html\{background:#120a26;color:#eef0ff\}<\/style>/,
      );

      for (const href of expectedFonts) {
        const preloadRe = new RegExp(
          `<link\\s+rel="preload"\\s+href="${href.replace(/\./g, '\\.')}"\\s+as="font"\\s+type="font/woff2"\\s+crossorigin>`,
        );
        expect(html, `${file}: preload for ${href}`).toMatch(preloadRe);
        expect(existsSync(join(SITE_DIR, href.slice(1))), `${href} must exist`).toBe(true);
      }

      expect(html, `${file}: explicit emblem width/height`).toMatch(
        /<img\s+src="\/assets\/emblem-2\.svg"\s+width="\d+"\s+height="\d+"/,
      );
    }
  });

  it('reserves .cli__bar height, pins .copy width, and gates tabs/hero on @media (scripting: enabled)', () => {
    expect(STYLES_CSS).toMatch(/\.cli__bar\s*\{[^}]*min-height:\s*\d+(?:\.\d+)?rem;/);
    expect(SITE_CSS).toMatch(/\.cli__bar\s*\{[^}]*min-height:\s*\d+(?:\.\d+)?rem;/);
    expect(SITE_CSS).toMatch(/\.cli__bar\s+\.copy\s*\{[^}]*min-width:\s*\d+(?:\.\d+)?rem;/);
    expect(SITE_CSS).toMatch(/\.cli__bar\s+\.copy\s*\{[^}]*line-height:\s*\d+(?:\.\d+)?;/);
    const scriptingBlock =
      /@media\s*\(scripting:\s*enabled\)\s*\{([\s\S]*?)\n\}/.exec(SITE_CSS)?.[1] ?? '';
    expect(scriptingBlock).toMatch(/\.tabs__list\s*\{\s*display:\s*flex;\s*\}/);
    expect(scriptingBlock).toMatch(
      /html:not\(\.js\)\s+\.tabs__panel\[hidden\]\s*\{[^}]*height:\s*0;/,
    );
    expect(scriptingBlock).toMatch(/animation:\s*tabs-panel-fallback\b/);
    expect(scriptingBlock).toMatch(/animation:\s*tabs-list-fallback\b/);
    expect(SITE_CSS).toMatch(/@keyframes\s+tabs-panel-fallback\s*\{[\s\S]*?height:\s*auto;/);
    expect(SITE_CSS).toMatch(/@keyframes\s+tabs-list-fallback\s*\{[\s\S]*?height:\s*0;/);
    expect(SITE_CSS).toMatch(/html:not\(\.js\)\s+\.tabs__panel\[hidden\]\s*\{\s*display:\s*block;/);
    expect(SITE_CSS).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*and\s*\(scripting:\s*enabled\)/,
    );
  });

  it('marks above-the-fold revealables .in before adding html.js so they never flash hidden', () => {
    const timeline: string[] = [];
    const makeEl = (name: string, top: number) => {
      const classes = new Set<string>();
      return {
        name,
        classes,
        getBoundingClientRect: () => ({ top }),
        classList: {
          add(cls: string) {
            classes.add(cls);
            timeline.push(`${name}:+${cls}`);
          },
          contains(cls: string) {
            return classes.has(cls);
          },
        },
      };
    };

    const aboveFold = makeEl('above', 400);
    const belowFold = makeEl('below', 1400);
    const observed: string[] = [];

    class FakeIntersectionObserver {
      observe(el: { name: string }) {
        observed.push(el.name);
      }
      unobserve() {}
    }

    const context = vm.createContext({
      window: {
        innerHeight: 900,
        isSecureContext: true,
        location: { pathname: '/how-it-works' },
        matchMedia: () => ({ matches: false }),
        addEventListener: () => {},
        IntersectionObserver: FakeIntersectionObserver,
      },
      IntersectionObserver: FakeIntersectionObserver,
      document: {
        documentElement: {
          classList: {
            add(cls: string) {
              timeline.push(`html:+${cls}`);
            },
          },
        },
        hidden: false,
        addEventListener: () => {},
        querySelectorAll(selector: string) {
          if (selector === '[data-reveal], .pipe, .bars') return [aboveFold, belowFold];
          return [];
        },
      },
      navigator: {},
      setTimeout: () => 0,
    });

    vm.runInContext(MAIN_JS, context);

    expect(timeline.indexOf('above:+in')).toBeGreaterThanOrEqual(0);
    expect(timeline.indexOf('html:+js')).toBeGreaterThan(timeline.indexOf('above:+in'));
    expect(aboveFold.classes.has('in')).toBe(true);
    expect(belowFold.classes.has('in')).toBe(false);
    expect(observed).toEqual(['below']);
  });
});
