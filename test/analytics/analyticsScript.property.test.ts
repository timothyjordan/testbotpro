import vm from 'node:vm';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { analyticsScript } from '../../scripts/site/analyticsInject.mjs';

const VALID_GA_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

const GA_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'.split('');
const GA_ALNUM_UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('');
const DISALLOWED_CHARS = [
  ' ',
  '\t',
  '\n',
  '\r',
  "'",
  '"',
  '`',
  '<',
  '>',
  '&',
  '?',
  '#',
  '/',
  '\\',
  ';',
  '=',
  ':',
  '.',
  ',',
  '(',
  ')',
  '{',
  '}',
  '[',
  ']',
  '$',
  '%',
  '+',
  '@',
  '!',
  '*',
  '~',
  '|',
  '^',
  '\0',
  'é',
  'Ω',
  '🚀',
];

const gaCharArb = fc.constantFrom(...GA_CHARS);
const disallowedCharArb = fc.constantFrom(...DISALLOWED_CHARS);

const validGaIdArb = fc.oneof(
  // Length 1 boundary
  gaCharArb,
  // Length 40 boundary
  fc.array(gaCharArb, { minLength: 40, maxLength: 40 }).map((cs) => cs.join('')),
  // Typical GA4 measurement IDs
  fc
    .array(fc.constantFrom(...GA_ALNUM_UPPER), { minLength: 6, maxLength: 12 })
    .map((cs) => `G-${cs.join('')}`),
  // Arbitrary valid IDs of length 1..40
  fc.array(gaCharArb, { minLength: 1, maxLength: 40 }).map((cs) => cs.join('')),
);

const invalidGaIdArb = fc.oneof(
  // Empty string boundary
  fc.constant(''),
  // Length 41 boundary (valid alphabet, one char too long)
  fc.array(gaCharArb, { minLength: 41, maxLength: 41 }).map((cs) => cs.join('')),
  // Over-length valid-alphabet strings
  fc.array(gaCharArb, { minLength: 42, maxLength: 80 }).map((cs) => cs.join('')),
  // Strings within length limit containing at least one disallowed character
  fc
    .tuple(
      fc.array(gaCharArb, { minLength: 0, maxLength: 19 }).map((cs) => cs.join('')),
      disallowedCharArb,
      fc.array(gaCharArb, { minLength: 0, maxLength: 19 }).map((cs) => cs.join('')),
    )
    .map(([prefix, bad, suffix]) => `${prefix}${bad}${suffix}`),
);

const nonBlockingDntArb = fc.constantFrom<unknown>(
  undefined,
  null,
  '0',
  'unspecified',
  '',
);

const nonBlockingGpcArb = fc.constantFrom<unknown>(undefined, null, false);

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
}

interface MockBrowserOptions {
  navigatorDoNotTrack?: unknown;
  windowDoNotTrack?: unknown;
  globalPrivacyControl?: unknown;
  initialDataLayer?: unknown[];
  hasHead?: boolean;
  headValue?: null | undefined;
}

interface MockBrowserResult {
  window: Record<string, unknown>;
  head: MockContainer | null;
  documentElement: MockContainer;
  createdElements: MockScriptElement[];
}

function createMockContainer(): MockContainer {
  const children: MockScriptElement[] = [];
  return {
    children,
    appendChild(child: MockScriptElement): MockScriptElement {
      children.push(child);
      return child;
    },
    append(...nodes: MockScriptElement[]): void {
      children.push(...nodes);
    },
  };
}

function runInBrowser(
  code: string,
  options: MockBrowserOptions = {},
): MockBrowserResult {
  const createdElements: MockScriptElement[] = [];
  const head =
    options.hasHead === false
      ? (options.headValue ?? null)
      : createMockContainer();
  const documentElement = createMockContainer();

  const document = {
    head,
    documentElement,
    createElement(tagName: string): MockScriptElement {
      const el: MockScriptElement = {
        tagName: String(tagName).toUpperCase(),
        async: false,
        src: '',
        attributes: {},
        setAttribute(name: string, value: string): void {
          const key = String(name).toLowerCase();
          this.attributes[key] = String(value);
          if (key === 'src') {
            this.src = String(value);
          }
          if (key === 'async') {
            this.async = true;
          }
        },
        getAttribute(name: string): string | null {
          const key = String(name).toLowerCase();
          return key in this.attributes ? (this.attributes[key] ?? null) : null;
        },
      };
      createdElements.push(el);
      return el;
    },
  };

  const navigator: Record<string, unknown> = {};
  if ('navigatorDoNotTrack' in options) {
    navigator.doNotTrack = options.navigatorDoNotTrack;
  }
  if ('globalPrivacyControl' in options) {
    navigator.globalPrivacyControl = options.globalPrivacyControl;
  }

  const sandbox: Record<string, unknown> = {
    navigator,
    document,
  };
  if ('windowDoNotTrack' in options) {
    sandbox.doNotTrack = options.windowDoNotTrack;
  }
  if ('initialDataLayer' in options) {
    sandbox.dataLayer = options.initialDataLayer;
  }
  sandbox.window = sandbox;
  sandbox.self = sandbox;

  const context = vm.createContext(sandbox);
  const script = new vm.Script(code);
  script.runInContext(context);

  return {
    window: sandbox,
    head: head && typeof head === 'object' ? (head as MockContainer) : null,
    documentElement,
    createdElements,
  };
}

function entryToArray(entry: unknown): unknown[] {
  expect(entry).not.toBeNull();
  expect(typeof entry).toBe('object');
  expect(typeof (entry as ArrayLike<unknown>).length).toBe('number');
  return Array.from(entry as ArrayLike<unknown>);
}

function isValidDateInstance(value: unknown): value is Date {
  return (
    Object.prototype.toString.call(value) === '[object Date]' &&
    typeof (value as Date).getTime === 'function' &&
    !Number.isNaN((value as Date).getTime())
  );
}

describe('analyticsScript (property-based)', () => {
  it('returns a string without throwing for any string input and matches the GA id validity rule', () => {
    fc.assert(
      fc.property(fc.string(), (input) => {
        const result = analyticsScript(input);
        expect(typeof result).toBe('string');
        if (VALID_GA_ID_RE.test(input)) {
          expect(result.length).toBeGreaterThan(0);
        } else {
          expect(result).toBe('');
        }
      }),
      { seed: 42, numRuns: 100 },
    );
  });

  it('returns empty string for all invalid GA ids (empty, over 40 chars, or disallowed chars)', () => {
    fc.assert(
      fc.property(invalidGaIdArb, (invalidId) => {
        expect(VALID_GA_ID_RE.test(invalidId)).toBe(false);
        expect(analyticsScript(invalidId)).toBe('');
      }),
      { seed: 42, numRuns: 100 },
    );
  });

  it('enforces exact length boundaries (accepts lengths 1 and 40, rejects lengths 0 and 41)', () => {
    fc.assert(
      fc.property(
        gaCharArb,
        fc.array(gaCharArb, { minLength: 40, maxLength: 40 }).map((cs) => cs.join('')),
        gaCharArb,
        (singleChar, len40, extraChar) => {
          expect(analyticsScript('')).toBe('');
          expect(analyticsScript(singleChar).length).toBeGreaterThan(0);
          expect(analyticsScript(len40).length).toBeGreaterThan(0);
          expect(analyticsScript(`${len40}${extraChar}`)).toBe('');
        },
      ),
      { seed: 42, numRuns: 100 },
    );
  });

  it('is deterministic for any valid GA id', () => {
    fc.assert(
      fc.property(validGaIdArb, (gaId) => {
        const first = analyticsScript(gaId);
        const second = analyticsScript(gaId);
        expect(first.length).toBeGreaterThan(0);
        expect(first).toBe(second);
      }),
      { seed: 42, numRuns: 100 },
    );
  });

  it('produces syntactically valid top-level JavaScript for every valid GA id', () => {
    fc.assert(
      fc.property(validGaIdArb, (gaId) => {
        const code = analyticsScript(gaId);
        expect(code.length).toBeGreaterThan(0);
        expect(() => new vm.Script(code)).not.toThrow();
      }),
      { seed: 42, numRuns: 100 },
    );
  });

  it('must never reference Partytown for any input', () => {
    fc.assert(
      fc.property(fc.oneof(validGaIdArb, invalidGaIdArb, fc.string()), (gaId) => {
        const result = analyticsScript(gaId);
        expect(result).not.toMatch(/partytown/i);
      }),
      { seed: 42, numRuns: 100 },
    );
  });

  it('initializes dataLayer, defines gtag, queues js and config, and appends async GA4 script to document.head when privacy signals allow', () => {
    fc.assert(
      fc.property(
        validGaIdArb,
        nonBlockingDntArb,
        nonBlockingDntArb,
        nonBlockingGpcArb,
        (gaId, navDnt, winDnt, gpc) => {
          const code = analyticsScript(gaId);
          const before = Date.now();
          const env = runInBrowser(code, {
            navigatorDoNotTrack: navDnt,
            windowDoNotTrack: winDnt,
            globalPrivacyControl: gpc,
            hasHead: true,
          });
          const after = Date.now();

          expect(Array.isArray(env.window.dataLayer)).toBe(true);
          const dataLayer = env.window.dataLayer as unknown[];
          expect(dataLayer).toHaveLength(2);

          const jsEntry = entryToArray(dataLayer[0]);
          expect(jsEntry).toHaveLength(2);
          expect(jsEntry[0]).toBe('js');
          expect(isValidDateInstance(jsEntry[1])).toBe(true);
          const timestamp = (jsEntry[1] as Date).getTime();
          expect(timestamp).toBeGreaterThanOrEqual(before - 1000);
          expect(timestamp).toBeLessThanOrEqual(after + 1000);

          const configEntry = entryToArray(dataLayer[1]);
          expect(configEntry).toEqual(['config', gaId]);

          expect(typeof env.window.gtag).toBe('function');
          const gtag = env.window.gtag as (...args: unknown[]) => void;
          gtag('event', 'page_view', { measurement: gaId });
          expect(dataLayer).toHaveLength(3);
          expect(entryToArray(dataLayer[2])).toEqual([
            'event',
            'page_view',
            { measurement: gaId },
          ]);

          expect(env.head?.children).toHaveLength(1);
          expect(env.documentElement.children).toHaveLength(0);
          const appended = env.head!.children[0]!;
          expect(appended.tagName).toBe('SCRIPT');
          expect(appended.async).toBe(true);
          expect(appended.src).toBe(
            `https://www.googletagmanager.com/gtag/js?id=${gaId}`,
          );
        },
      ),
      { seed: 42, numRuns: 50 },
    );
  });

  it('preserves pre-existing window.dataLayer entries before queueing js and config', () => {
    fc.assert(
      fc.property(
        validGaIdArb,
        fc.array(
          fc.oneof(
            fc.string(),
            fc.integer(),
            fc.record({ event: fc.string(), value: fc.integer() }),
          ),
          { minLength: 1, maxLength: 8 },
        ),
        (gaId, existingEntries) => {
          const initial = existingEntries.map((item) =>
            typeof item === 'object' && item !== null ? { ...item } : item,
          );
          const env = runInBrowser(analyticsScript(gaId), {
            initialDataLayer: initial,
            hasHead: true,
          });

          expect(Array.isArray(env.window.dataLayer)).toBe(true);
          const dataLayer = env.window.dataLayer as unknown[];
          expect(dataLayer).toHaveLength(existingEntries.length + 2);
          expect(dataLayer.slice(0, existingEntries.length)).toEqual(
            existingEntries,
          );

          const jsEntry = entryToArray(dataLayer[existingEntries.length]);
          expect(jsEntry).toHaveLength(2);
          expect(jsEntry[0]).toBe('js');
          expect(isValidDateInstance(jsEntry[1])).toBe(true);

          const configEntry = entryToArray(dataLayer[existingEntries.length + 1]);
          expect(configEntry).toEqual(['config', gaId]);
        },
      ),
      { seed: 42, numRuns: 50 },
    );
  });

  it('falls back to document.documentElement when document.head is absent', () => {
    fc.assert(
      fc.property(
        validGaIdArb,
        fc.constantFrom<null | undefined>(null, undefined),
        (gaId, missingHead) => {
          const env = runInBrowser(analyticsScript(gaId), {
            hasHead: false,
            headValue: missingHead,
          });

          expect(env.documentElement.children).toHaveLength(1);
          const appended = env.documentElement.children[0]!;
          expect(appended.tagName).toBe('SCRIPT');
          expect(appended.async).toBe(true);
          expect(appended.src).toBe(
            `https://www.googletagmanager.com/gtag/js?id=${gaId}`,
          );

          expect(Array.isArray(env.window.dataLayer)).toBe(true);
          expect(typeof env.window.gtag).toBe('function');
          const dataLayer = env.window.dataLayer as unknown[];
          expect(dataLayer).toHaveLength(2);
          expect(entryToArray(dataLayer[1])).toEqual(['config', gaId]);
        },
      ),
      { seed: 42, numRuns: 50 },
    );
  });

  it('exits early without initializing dataLayer, setting gtag, or appending scripts when navigator.doNotTrack is "1"', () => {
    fc.assert(
      fc.property(
        validGaIdArb,
        nonBlockingDntArb,
        nonBlockingGpcArb,
        fc.boolean(),
        (gaId, winDnt, gpc, hasHead) => {
          const env = runInBrowser(analyticsScript(gaId), {
            navigatorDoNotTrack: '1',
            windowDoNotTrack: winDnt,
            globalPrivacyControl: gpc,
            hasHead,
          });

          expect(env.window.dataLayer).toBeUndefined();
          expect(env.window.gtag).toBeUndefined();
          expect(env.head?.children ?? []).toHaveLength(0);
          expect(env.documentElement.children).toHaveLength(0);
        },
      ),
      { seed: 42, numRuns: 50 },
    );
  });

  it('exits early without initializing dataLayer, setting gtag, or appending scripts when window.doNotTrack is "1"', () => {
    fc.assert(
      fc.property(
        validGaIdArb,
        nonBlockingDntArb,
        nonBlockingGpcArb,
        fc.boolean(),
        (gaId, navDnt, gpc, hasHead) => {
          const env = runInBrowser(analyticsScript(gaId), {
            navigatorDoNotTrack: navDnt,
            windowDoNotTrack: '1',
            globalPrivacyControl: gpc,
            hasHead,
          });

          expect(env.window.dataLayer).toBeUndefined();
          expect(env.window.gtag).toBeUndefined();
          expect(env.head?.children ?? []).toHaveLength(0);
          expect(env.documentElement.children).toHaveLength(0);
        },
      ),
      { seed: 42, numRuns: 50 },
    );
  });

  it('exits early without initializing dataLayer, setting gtag, or appending scripts when navigator.globalPrivacyControl is true', () => {
    fc.assert(
      fc.property(
        validGaIdArb,
        nonBlockingDntArb,
        nonBlockingDntArb,
        fc.boolean(),
        (gaId, navDnt, winDnt, hasHead) => {
          const env = runInBrowser(analyticsScript(gaId), {
            navigatorDoNotTrack: navDnt,
            windowDoNotTrack: winDnt,
            globalPrivacyControl: true,
            hasHead,
          });

          expect(env.window.dataLayer).toBeUndefined();
          expect(env.window.gtag).toBeUndefined();
          expect(env.head?.children ?? []).toHaveLength(0);
          expect(env.documentElement.children).toHaveLength(0);
        },
      ),
      { seed: 42, numRuns: 50 },
    );
  });

  it('must not push to an existing window.dataLayer or append any script when any DNT or GPC signal is set', () => {
    const activePrivacyComboArb = fc
      .tuple(fc.boolean(), fc.boolean(), fc.boolean())
      .filter(([navDnt, winDnt, gpc]) => navDnt || winDnt || gpc);

    fc.assert(
      fc.property(
        validGaIdArb,
        activePrivacyComboArb,
        fc.array(fc.string(), { minLength: 0, maxLength: 5 }),
        fc.boolean(),
        (gaId, [navDntOn, winDntOn, gpcOn], existing, hasHead) => {
          const initialDataLayer = [...existing];
          const env = runInBrowser(analyticsScript(gaId), {
            navigatorDoNotTrack: navDntOn ? '1' : '0',
            windowDoNotTrack: winDntOn ? '1' : '0',
            globalPrivacyControl: gpcOn,
            initialDataLayer,
            hasHead,
          });

          expect(env.window.dataLayer).toEqual(existing);
          expect(env.window.gtag).toBeUndefined();
          expect(env.head?.children ?? []).toHaveLength(0);
          expect(env.documentElement.children).toHaveLength(0);
        },
      ),
      { seed: 42, numRuns: 50 },
    );
  });
});
