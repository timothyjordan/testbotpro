import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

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
  clipboardSucceeds?: boolean;
  gtag?: (...args: unknown[]) => void;
}): { button: MockButton; copiedText: string[] } {
  const copiedText: string[] = [];
  let createdButton: MockButton | undefined;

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

  const documentStub = {
    documentElement: { classList: { add: () => {} } },
    hidden: false,
    body: {
      appendChild: () => {},
      removeChild: () => {},
    },
    execCommand: () => false,
    addEventListener: () => {},
    createElement: (tag: string) => {
      if (tag === 'button') return makeButton();
      return {
        value: '',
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
    isSecureContext: true,
    location: { pathname: options.pathname ?? '/' },
    matchMedia: () => ({ matches: true }),
    addEventListener: () => {},
  };
  if (options.gtag) {
    windowStub.gtag = options.gtag;
  }

  const navigatorStub = {
    clipboard: {
      writeText: async (text: string) => {
        if (options.clipboardSucceeds === false) {
          throw new Error('clipboard denied');
        }
        copiedText.push(text);
      },
    },
  };

  const sandbox = {
    window: windowStub,
    document: documentStub,
    navigator: navigatorStub,
    setTimeout: () => 0,
  };
  vm.runInNewContext(MAIN_JS_SOURCE, sandbox);

  if (!createdButton) {
    throw new Error('Expected main.js to append a copy button');
  }
  return { button: createdButton, copiedText };
}

describe('site copy_command GA4 tracking', () => {
  it('fires a GA4 copy_command event with page_path and first-line command_preview on copy', async () => {
    const gtag = vi.fn();
    const { button, copiedText } = runMainJs({
      innerText: '$ npx testbotpro init\n$ npx testbotpro plan',
      pathname: '/getting-started',
      gtag,
    });

    await button.click();

    expect(copiedText).toEqual(['npx testbotpro init\nnpx testbotpro plan']);
    expect(button.textContent).toBe('copied');
    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith('event', 'copy_command', {
      page_path: '/getting-started',
      command_preview: 'npx testbotpro init',
    });
  });

  it('caps command_preview at 60 characters', async () => {
    const gtag = vi.fn();
    const longCommand =
      'npx testbotpro plan --modes adversarial,property,e2e-http,e2e-browser,e2e-cli --strict';
    const { button } = runMainJs({
      innerText: `$ ${longCommand}`,
      pathname: '/how-it-works',
      gtag,
    });

    await button.click();

    expect(gtag).toHaveBeenCalledWith('event', 'copy_command', {
      page_path: '/how-it-works',
      command_preview: longCommand.slice(0, 60),
    });
  });

  it('does not fire copy_command when clipboard copy fails', async () => {
    const gtag = vi.fn();
    const { button } = runMainJs({
      innerText: '$ npx testbotpro init',
      clipboardSucceeds: false,
      gtag,
    });

    await button.click();

    expect(button.textContent).toBe('copy failed');
    expect(gtag).not.toHaveBeenCalled();
  });

  it('succeeds silently when window.gtag is undefined or throws', async () => {
    const noGtag = runMainJs({ innerText: '$ npx testbotpro init' });
    await noGtag.button.click();
    expect(noGtag.button.textContent).toBe('copied');
    expect(noGtag.copiedText).toEqual(['npx testbotpro init']);

    const throwingGtag = runMainJs({
      innerText: '$ npx testbotpro init',
      gtag: () => {
        throw new Error('gtag failed');
      },
    });
    await expect(throwingGtag.button.click()).resolves.toBeUndefined();
    expect(throwingGtag.button.textContent).toBe('copied');
  });
});
