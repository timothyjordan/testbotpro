import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { analyticsScript } from '../../scripts/site/analyticsInject.mjs';

interface MockScriptElement {
  tagName: string;
  async: boolean;
  src: string;
  attributes: Record<string, string>;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
}

interface MockContainer {
  children: MockScriptElement[];
  appendChild(child: MockScriptElement): MockScriptElement;
  append(...children: MockScriptElement[]): void;
  insertBefore(child: MockScriptElement, ref?: MockScriptElement | null): MockScriptElement;
}

interface MockBrowserOptions {
  navigator?: Record<string, unknown>;
  windowDoNotTrack?: unknown;
  initialDataLayer?: unknown[];
  head?: 'present' | 'null' | 'undefined';
}

interface MockBrowserResult {
  window: Record<string, unknown>;
  head: MockContainer | null | undefined;
  documentElement: MockContainer;
  createdElements: MockScriptElement[];
}

function createMockContainer(): MockContainer {
  const container: MockContainer = {
    children: [],
    appendChild(child: MockScriptElement) {
      container.children.push(child);
      return child;
    },
    append(...children: MockScriptElement[]) {
      container.children.push(...children);
    },
    insertBefore(child: MockScriptElement) {
      container.children.push(child);
      return child;
    },
  };
  return container;
}

function createMockElement(tag: string): MockScriptElement {
  const el: MockScriptElement = {
    tagName: tag.toUpperCase(),
    async: false,
    src: '',
    attributes: {},
    setAttribute(name: string, value: string) {
      const lower = name.toLowerCase();
      el.attributes[lower] = String(value);
      if (lower === 'async') {
        el.async = true;
      } else if (lower === 'src') {
        el.src = String(value);
      }
    },
    getAttribute(name: string) {
      const lower = name.toLowerCase();
      if (lower === 'src') return el.src || null;
      if (lower === 'async') return el.async ? (el.attributes.async ?? '') : null;
      return lower in el.attributes ? (el.attributes[lower] ?? null) : null;
    },
  };
  return el;
}

function runInMockBrowser(code: string, options: MockBrowserOptions = {}): MockBrowserResult {
  const headMode = options.head ?? 'present';
  const head = headMode === 'present' ? createMockContainer() : headMode === 'null' ? null : undefined;
  const documentElement = createMockContainer();
  const createdElements: MockScriptElement[] = [];

  const documentObj: Record<string, unknown> = {
    documentElement,
    createElement(tag: string) {
      const el = createMockElement(tag);
      createdElements.push(el);
      return el;
    },
  };
  if (headMode !== 'undefined') {
    documentObj.head = head;
  }

  const navigatorObj: Record<string, unknown> = { ...(options.navigator ?? {}) };
  const win: Record<string, unknown> = {
    navigator: navigatorObj,
    document: documentObj,
  };

  if ('windowDoNotTrack' in options) {
    win.doNotTrack = options.windowDoNotTrack;
  }
  if (options.initialDataLayer !== undefined) {
    win.dataLayer = options.initialDataLayer;
  }

  const context = vm.createContext(win);
  vm.runInContext('this.window = this; this.self = this;', context);

  const script = new vm.Script(code, { filename: 'analytics.js' });
  script.runInContext(context);

  return {
    window: win,
    head,
    documentElement,
    createdElements,
  };
}

function toEntryArray(entry: unknown): unknown[] {
  if (entry == null || typeof entry !== 'object') {
    return [];
  }
  return Array.from(entry as ArrayLike<unknown>);
}

function isValidDateObject(value: unknown): value is Date {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.prototype.toString.call(value) === '[object Date]' &&
    typeof (value as Date).getTime === 'function' &&
    !Number.isNaN((value as Date).getTime())
  );
}

describe('analyticsScript', () => {
  describe('invalid GA id handling', () => {
    const invalidIds: Array<[string, string]> = [
      ['empty string', ''],
      ['space only', ' '],
      ['tab only', '\t'],
      ['newline only', '\n'],
      ['leading space', ' G-ABC12345'],
      ['trailing space', 'G-ABC12345 '],
      ['trailing newline', 'G-ABC12345\n'],
      ['leading newline', '\nG-ABC12345'],
      ['embedded newline', 'G-ABC\n12345'],
      ['carriage return', 'G-ABC12345\r'],
      ['internal space', 'G-ABC 12345'],
      ['41 characters (over 40 limit)', 'G-' + 'A'.repeat(39)],
      ['41 alphanumeric characters', 'a'.repeat(41)],
      ['100 characters', 'A'.repeat(100)],
      ['contains dot', 'G-ABC.123'],
      ['contains slash', 'G-ABC/123'],
      ['contains backslash', 'G-ABC\\123'],
      ['contains query mark', 'G-ABC?foo=1'],
      ['contains ampersand', 'G-ABC&foo=1'],
      ['contains hash', 'G-ABC#frag'],
      ['contains plus', 'G-ABC+123'],
      ['single-quote JS injection', "G-ABC';alert(1);//"],
      ['double-quote JS injection', 'G-ABC";alert(1);//'],
      ['HTML script breakout', 'G-ABC</script>'],
      ['null byte', 'G-ABC\0DEF'],
      ['non-ASCII letter', 'G-ABC123é'],
      ['fullwidth Unicode digits', 'G-１２３４５'],
      ['emoji', 'G-ABC🚀'],
    ];

    it.each(invalidIds)('returns empty string for invalid id: %s', (_label, badId) => {
      expect(() => analyticsScript(badId)).not.toThrow();
      expect(analyticsScript(badId)).toBe('');
    });

    it('returns empty string without throwing for non-string runtime inputs', () => {
      const nonStrings: unknown[] = [undefined, null, 12345, true, {}, []];
      for (const value of nonStrings) {
        expect(() => analyticsScript(value as string)).not.toThrow();
        expect(analyticsScript(value as string)).toBe('');
      }
    });
  });

  describe('valid GA id boundaries and syntax', () => {
    const fortyCharId = 'G-' + 'aZ09_-'.repeat(6) + 'AB';
    const validIds = [
      'G-ABC1234567',
      'a',
      'Z',
      '0',
      '_',
      '-',
      'UA-123456-1',
      'AW_987654321',
      fortyCharId,
    ];

    it('confirms 40-character boundary fixture is exactly 40 chars', () => {
      expect(fortyCharId).toHaveLength(40);
    });

    it.each(validIds)('returns non-empty syntactically valid JS for valid id %s', (gaId) => {
      expect(() => analyticsScript(gaId)).not.toThrow();
      const code = analyticsScript(gaId);
      expect(typeof code).toBe('string');
      expect(code.length).toBeGreaterThan(0);
      expect(() => new vm.Script(code, { filename: 'analytics.js' })).not.toThrow();
    });

    it('must not reference Partytown', () => {
      const code = analyticsScript('G-TEST123456');
      expect(code).not.toMatch(/partytown/i);
    });
  });

  describe('browser execution when privacy signals allow analytics', () => {
    it('initializes dataLayer, defines gtag, queues js + config, and appends async script to document.head', () => {
      const gaId = 'G-XYZ9876543';
      const code = analyticsScript(gaId);
      const before = Date.now();
      const env = runInMockBrowser(code);
      const after = Date.now();

      expect(Array.isArray(env.window.dataLayer)).toBe(true);
      expect(typeof env.window.gtag).toBe('function');

      const dataLayer = env.window.dataLayer as unknown[];
      const entries = dataLayer.map(toEntryArray);

      const jsIdx = entries.findIndex((e) => e[0] === 'js');
      const configIdx = entries.findIndex((e) => e[0] === 'config' && e[1] === gaId);

      expect(jsIdx).toBeGreaterThanOrEqual(0);
      expect(configIdx).toBeGreaterThan(jsIdx);

      const jsDate = entries[jsIdx]![1];
      expect(isValidDateObject(jsDate)).toBe(true);
      expect((jsDate as Date).getTime()).toBeGreaterThanOrEqual(before - 1000);
      expect((jsDate as Date).getTime()).toBeLessThanOrEqual(after + 1000);

      expect(env.head?.children).toHaveLength(1);
      expect(env.documentElement.children).toHaveLength(0);

      const scriptEl = env.head!.children[0]!;
      expect(scriptEl.tagName).toBe('SCRIPT');
      expect(scriptEl.async).toBe(true);
      expect(scriptEl.src).toBe(`https://www.googletagmanager.com/gtag/js?id=${gaId}`);
    });

    it('defines a working window.gtag that queues subsequent calls onto window.dataLayer', () => {
      const code = analyticsScript('G-CALLTEST01');
      const env = runInMockBrowser(code);
      const gtag = env.window.gtag as (...args: unknown[]) => void;
      const dataLayer = env.window.dataLayer as unknown[];
      const initialLength = dataLayer.length;

      gtag('event', 'signup', { method: 'email' });

      expect(dataLayer).toHaveLength(initialLength + 1);
      expect(toEntryArray(dataLayer[dataLayer.length - 1])).toEqual([
        'event',
        'signup',
        { method: 'email' },
      ]);
    });

    it('preserves existing entries in window.dataLayer', () => {
      const existingFirst = { event: 'preloaded' };
      const existingSecond = ['consent', 'default', { analytics_storage: 'denied' }];
      const gaId = 'G-PRESERVE99';
      const code = analyticsScript(gaId);

      const env = runInMockBrowser(code, {
        initialDataLayer: [existingFirst, existingSecond],
      });

      const dataLayer = env.window.dataLayer as unknown[];
      expect(dataLayer[0]).toBe(existingFirst);
      expect(dataLayer[1]).toBe(existingSecond);

      const addedEntries = dataLayer.slice(2).map(toEntryArray);
      expect(addedEntries.some((e) => e[0] === 'js' && isValidDateObject(e[1]))).toBe(true);
      expect(addedEntries.some((e) => e[0] === 'config' && e[1] === gaId)).toBe(true);
    });

    it('falls back to document.documentElement when document.head is null', () => {
      const gaId = 'G-NOHEAD0001';
      const code = analyticsScript(gaId);
      const env = runInMockBrowser(code, { head: 'null' });

      expect(Array.isArray(env.window.dataLayer)).toBe(true);
      expect(typeof env.window.gtag).toBe('function');
      expect(env.documentElement.children).toHaveLength(1);

      const scriptEl = env.documentElement.children[0]!;
      expect(scriptEl.tagName).toBe('SCRIPT');
      expect(scriptEl.async).toBe(true);
      expect(scriptEl.src).toBe(`https://www.googletagmanager.com/gtag/js?id=${gaId}`);
    });

    it('falls back to document.documentElement when document.head is undefined', () => {
      const gaId = 'G-UNDEFHEAD1';
      const code = analyticsScript(gaId);
      const env = runInMockBrowser(code, { head: 'undefined' });

      expect(Array.isArray(env.window.dataLayer)).toBe(true);
      expect(typeof env.window.gtag).toBe('function');
      expect(env.documentElement.children).toHaveLength(1);

      const scriptEl = env.documentElement.children[0]!;
      expect(scriptEl.tagName).toBe('SCRIPT');
      expect(scriptEl.async).toBe(true);
      expect(scriptEl.src).toBe(`https://www.googletagmanager.com/gtag/js?id=${gaId}`);
    });

    it('handles boundary 40-character GA id accurately in config and script src', () => {
      const gaId = 'G-' + 'aZ09_-'.repeat(6) + 'XY';
      expect(gaId).toHaveLength(40);
      const code = analyticsScript(gaId);
      const env = runInMockBrowser(code);

      const entries = (env.window.dataLayer as unknown[]).map(toEntryArray);
      expect(entries.some((e) => e[0] === 'config' && e[1] === gaId)).toBe(true);
      expect(env.head?.children).toHaveLength(1);
      expect(env.head!.children[0]!.src).toBe(`https://www.googletagmanager.com/gtag/js?id=${gaId}`);
    });

    it.each([
      ['navigator.doNotTrack is "0"', { navigator: { doNotTrack: '0' } }],
      ['navigator.doNotTrack is "unspecified"', { navigator: { doNotTrack: 'unspecified' } }],
      ['navigator.doNotTrack is null', { navigator: { doNotTrack: null } }],
      ['window.doNotTrack is "0"', { windowDoNotTrack: '0' }],
      ['window.doNotTrack is null', { windowDoNotTrack: null }],
      ['navigator.globalPrivacyControl is false', { navigator: { globalPrivacyControl: false } }],
      ['navigator.globalPrivacyControl is null', { navigator: { globalPrivacyControl: null } }],
      [
        'navigator.globalPrivacyControl is truthy string "false" (must require === true)',
        { navigator: { globalPrivacyControl: 'false' } },
      ],
    ] as Array<[string, MockBrowserOptions]>)(
      'loads analytics when privacy signal is not enabled: %s',
      (_label, options) => {
        const gaId = 'G-ALLOW12345';
        const code = analyticsScript(gaId);
        const env = runInMockBrowser(code, options);

        expect(Array.isArray(env.window.dataLayer)).toBe(true);
        expect(typeof env.window.gtag).toBe('function');
        expect(env.head?.children).toHaveLength(1);
        expect(env.head!.children[0]!.src).toBe(
          `https://www.googletagmanager.com/gtag/js?id=${gaId}`,
        );
      },
    );
  });

  describe('privacy signal opt-out (DNT and GPC)', () => {
    const optOutCases: Array<[string, MockBrowserOptions]> = [
      ['navigator.doNotTrack === "1"', { navigator: { doNotTrack: '1' } }],
      ['window.doNotTrack === "1"', { windowDoNotTrack: '1' }],
      ['navigator.globalPrivacyControl === true', { navigator: { globalPrivacyControl: true } }],
      [
        'all privacy signals set',
        {
          navigator: { doNotTrack: '1', globalPrivacyControl: true },
          windowDoNotTrack: '1',
        },
      ],
    ];

    it.each(optOutCases)(
      'exits early without initializing dataLayer, defining gtag, or appending script when %s',
      (_label, options) => {
        const code = analyticsScript('G-OPTEDOUT01');
        const env = runInMockBrowser(code, options);

        expect(env.window.dataLayer).toBeUndefined();
        expect(env.window.gtag).toBeUndefined();
        expect(env.head?.children).toHaveLength(0);
        expect(env.documentElement.children).toHaveLength(0);
      },
    );

    it.each(optOutCases)(
      'must not push to pre-existing window.dataLayer or append script when %s',
      (_label, options) => {
        const existing = { event: 'existing_before_dnt' };
        const initialDataLayer = [existing];
        const code = analyticsScript('G-OPTEDOUT02');
        const env = runInMockBrowser(code, {
          ...options,
          initialDataLayer,
        });

        expect(env.window.dataLayer).toEqual([existing]);
        expect((env.window.dataLayer as unknown[]).length).toBe(1);
        expect(env.window.gtag).toBeUndefined();
        expect(env.head?.children).toHaveLength(0);
        expect(env.documentElement.children).toHaveLength(0);
      },
    );

    it.each(optOutCases)(
      'must not append to document.documentElement fallback when head is null and %s',
      (_label, options) => {
        const code = analyticsScript('G-OPTEDOUT03');
        const env = runInMockBrowser(code, {
          ...options,
          head: 'null',
        });

        expect(env.window.dataLayer).toBeUndefined();
        expect(env.window.gtag).toBeUndefined();
        expect(env.documentElement.children).toHaveLength(0);
      },
    );
  });
});
