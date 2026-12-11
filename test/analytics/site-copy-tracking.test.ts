import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { analyticsScript } from '../../scripts/site/analyticsInject.mjs';

const MAIN_JS_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'site', 'main.js');
const MAIN_JS_SOURCE = readFileSync(MAIN_JS_PATH, 'utf8');

interface MockButton {
  type: string;
  className: string;
  textContent: string;
  dataset: Record<string, string>;
  attributes: Record<string, string>;
  setAttribute: (name: string, value: string) => void;
  addEventListener: (event: string, handler: () => Promise<void> | void) => void;
  click: () => Promise<void>;
}

function runMainJs(options: {
  innerText: string;
  pathname?: string;
  isSecureContext?: boolean;
  clipboardSucceeds?: boolean;
  execCommandSucceeds?: boolean;
  gtag?: unknown;
  preloadAnalytics?: { gaId: string; doNotTrack?: string; globalPrivacyControl?: boolean };
}): {
  button: MockButton;
  copiedText: string[];
  setTimeoutSpy: ReturnType<typeof vi.fn>;
  windowStub: Record<string, unknown>;
} {
  const copiedText: string[] = [];
  let createdButton: MockButton | undefined;
  const setTimeoutSpy = vi.fn(() => 0);

  const bar = {
    closest: () => ({
      querySelector: () => ({ innerText: options.innerText }),
    }),
    appendChild: (el: MockButton) => {
      createdButton = el;
    },
  };

  const makeButton = (): MockButton => {
    let clickHandler: (() => Promise<void> | void) | undefined;
    return {
      type: '',
      className: '',
      textContent: '',
      dataset: {},
      attributes: {},
      setAttribute(name, value) {
        this.attributes[name] = value;
      },
      addEventListener(event, handler) {
        if (event === 'click') clickHandler = handler;
      },
      async click() {
        await clickHandler?.();
      },
    };
  };

  let lastTextareaValue = '';
  const documentStub = {
    documentElement: {
      classList: { add: () => {} },
      appendChild: () => {},
    },
    head: { appendChild: () => {} },
    hidden: false,
    body: {
      appendChild: (el: { value?: string }) => {
        if (typeof el.value === 'string') lastTextareaValue = el.value;
      },
      removeChild: () => {},
    },
    execCommand: (cmd: string) => {
      if (cmd === 'copy' && options.execCommandSucceeds) {
        copiedText.push(lastTextareaValue);
        return true;
      }
      return false;
    },
    addEventListener: () => {},
    createElement: (tag: string) => {
      if (tag === 'button') return makeButton();
      return {
        value: '',
        async: false,
        src: '',
        style: {},
        setAttribute: () => {},
        select: () => {},
      };
    },
    querySelectorAll: (selector: string) => {
      if (selector === '.cli[data-copy] .cli__bar') return [bar];
      return [];
    },
  };

  const windowStub: Record<string, unknown> = {
    isSecureContext: options.isSecureContext ?? true,
    location: { pathname: options.pathname ?? '/' },
    matchMedia: () => ({ matches: true }),
    addEventListener: () => {},
  };
  if (options.gtag !== undefined) {
    windowStub.gtag = options.gtag;
  }

  const navigatorStub: Record<string, unknown> = {
    clipboard: {
      writeText: async (text: string) => {
        if (options.clipboardSucceeds === false) {
          throw new Error('clipboard denied');
        }
        copiedText.push(text);
      },
    },
  };
  if (options.preloadAnalytics?.doNotTrack !== undefined) {
    navigatorStub.doNotTrack = options.preloadAnalytics.doNotTrack;
  }
  if (options.preloadAnalytics?.globalPrivacyControl !== undefined) {
    navigatorStub.globalPrivacyControl = options.preloadAnalytics.globalPrivacyControl;
  }

  const sandbox = {
    window: windowStub,
    document: documentStub,
    navigator: navigatorStub,
    setTimeout: setTimeoutSpy,
  };
  const context = vm.createContext(sandbox);
  if (options.preloadAnalytics) {
    vm.runInContext(analyticsScript(options.preloadAnalytics.gaId), context);
  }
  vm.runInContext(MAIN_JS_SOURCE, context);

  if (!createdButton) {
    throw new Error('Expected main.js to append a copy button');
  }
  return { button: createdButton, copiedText, setTimeoutSpy, windowStub };
}

describe('site copy_command GA4 tracking', () => {
  it('fires a GA4 copy_command event with page_path and first-line command_preview on copy', async () => {
    const gtag = vi.fn();
    const { button, copiedText } = runMainJs({
      innerText: '$ npx testbotpro init\r\n$ npx testbotpro plan',
      pathname: '/getting-started',
      gtag,
    });

    await button.click();

    expect(copiedText).toEqual(['npx testbotpro init\r\nnpx testbotpro plan']);
    expect(button.textContent).toBe('copied');
    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith('event', 'copy_command', {
      page_path: '/getting-started',
      command_preview: 'npx testbotpro init',
    });
  });

  it('caps command_preview at 60 characters and trims trailing whitespace', async () => {
    const gtag = vi.fn();
    const cmdWithSpaceAt60 =
      'npx testbotpro plan --modes adversarial,property --spec     extra-args';
    const { button } = runMainJs({
      innerText: `$ ${cmdWithSpaceAt60}`,
      pathname: '/how-it-works',
      gtag,
    });

    await button.click();

    expect(gtag).toHaveBeenCalledWith('event', 'copy_command', {
      page_path: '/how-it-works',
      command_preview: cmdWithSpaceAt60.slice(0, 60).trimEnd(),
    });
    const sentPreview = (gtag.mock.calls[0]?.[2] as { command_preview: string }).command_preview;
    expect(sentPreview.endsWith(' ')).toBe(false);
    expect(sentPreview.length).toBeLessThanOrEqual(60);
  });

  it('does not fire copy_command when clipboard copy fails or command text is empty', async () => {
    const failedGtag = vi.fn();
    const failed = runMainJs({
      innerText: '$ npx testbotpro init',
      clipboardSucceeds: false,
      gtag: failedGtag,
    });
    await failed.button.click();
    expect(failed.button.textContent).toBe('copy failed');
    expect(failedGtag).not.toHaveBeenCalled();

    const emptyGtag = vi.fn();
    const empty = runMainJs({
      innerText: '$   ',
      gtag: emptyGtag,
    });
    await empty.button.click();
    expect(emptyGtag).not.toHaveBeenCalled();
  });

  it('fires copy_command on legacy execCommand fallback when clipboard API is unavailable', async () => {
    const gtag = vi.fn();
    const { button, copiedText } = runMainJs({
      innerText: '$ npx testbotpro plan',
      pathname: '/',
      isSecureContext: false,
      execCommandSucceeds: true,
      gtag,
    });

    await button.click();

    expect(copiedText).toEqual(['npx testbotpro plan']);
    expect(button.textContent).toBe('copied');
    expect(gtag).toHaveBeenCalledWith('event', 'copy_command', {
      page_path: '/',
      command_preview: 'npx testbotpro plan',
    });
  });

  it('succeeds silently and still schedules button reset when gtag is absent, non-function, or throws', async () => {
    const noGtag = runMainJs({ innerText: '$ npx testbotpro init' });
    await noGtag.button.click();
    expect(noGtag.button.textContent).toBe('copied');
    expect(noGtag.button.dataset.copied).toBe('1');
    expect(noGtag.setTimeoutSpy).toHaveBeenCalledTimes(1);

    const nullGtag = runMainJs({ innerText: '$ npx testbotpro init', gtag: null });
    await nullGtag.button.click();
    expect(nullGtag.button.textContent).toBe('copied');

    const throwingGtag = runMainJs({
      innerText: '$ npx testbotpro init',
      gtag: () => {
        throw new Error('gtag failed');
      },
    });
    await expect(throwingGtag.button.click()).resolves.toBeUndefined();
    expect(throwingGtag.button.textContent).toBe('copied');
    expect(throwingGtag.button.dataset.copied).toBe('1');
    expect(throwingGtag.setTimeoutSpy).toHaveBeenCalledTimes(1);
  });

  it('integrates with analyticsScript: queues copy_command normally and stays silent under DNT/GPC', async () => {
    const enabled = runMainJs({
      innerText: '$ npx testbotpro init',
      pathname: '/getting-started',
      preloadAnalytics: { gaId: 'G-TEST123' },
    });
    await enabled.button.click();
    const dataLayer = enabled.windowStub.dataLayer as Array<IArguments>;
    const copyCall = dataLayer.find((entry) => entry[0] === 'event' && entry[1] === 'copy_command');
    expect(copyCall).toBeDefined();
    expect(copyCall?.[2]).toEqual({
      page_path: '/getting-started',
      command_preview: 'npx testbotpro init',
    });

    const dnt = runMainJs({
      innerText: '$ npx testbotpro init',
      preloadAnalytics: { gaId: 'G-TEST123', doNotTrack: '1' },
    });
    await dnt.button.click();
    expect(dnt.windowStub.gtag).toBeUndefined();
    expect(dnt.windowStub.dataLayer).toBeUndefined();

    const gpc = runMainJs({
      innerText: '$ npx testbotpro init',
      preloadAnalytics: { gaId: 'G-TEST123', globalPrivacyControl: true },
    });
    await gpc.button.click();
    expect(gpc.windowStub.gtag).toBeUndefined();
    expect(gpc.windowStub.dataLayer).toBeUndefined();
  });
});
