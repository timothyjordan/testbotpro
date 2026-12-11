import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAIN_JS = readFileSync(join(ROOT, 'site', 'main.js'), 'utf8');
const GETTING_STARTED_HTML = readFileSync(join(ROOT, 'site', 'getting-started.html'), 'utf8');

interface MockTab {
  id: string;
  attrs: Record<string, string>;
  tabIndex: number;
  focused: boolean;
  listeners: Record<string, Array<(event?: Record<string, unknown>) => void>>;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  addEventListener(type: string, handler: (event?: Record<string, unknown>) => void): void;
  focus(): void;
}

interface MockPanel {
  id: string;
  hidden: boolean;
}

function makeTab(id: string, controls: string, selected: boolean): MockTab {
  return {
    id,
    attrs: {
      'aria-controls': controls,
      'aria-selected': selected ? 'true' : 'false',
    },
    tabIndex: selected ? 0 : -1,
    focused: false,
    listeners: {},
    getAttribute(name) {
      return this.attrs[name] ?? null;
    },
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
    addEventListener(type, handler) {
      this.listeners[type] = [...(this.listeners[type] ?? []), handler];
    },
    focus() {
      this.focused = true;
    },
  };
}

describe('site hook tabs', () => {
  it('renders Generic (default), Claude Code, Antigravity, and Cursor tabs in order', () => {
    const tabMatches = [
      ...GETTING_STARTED_HTML.matchAll(
        /<button[^>]*role="tab"[^>]*aria-selected="(true|false)"[^>]*>([^<]+)<\/button>/g,
      ),
    ];
    expect(tabMatches.map((m) => [m[2], m[1]])).toEqual([
      ['Generic (Git)', 'true'],
      ['Claude Code', 'false'],
      ['Antigravity', 'false'],
      ['Cursor', 'false'],
    ]);
  });

  it('switches active panel on click and supports arrow/Home/End keyboard navigation', () => {
    const tabs = [
      makeTab('hook-tab-generic', 'hook-panel-generic', true),
      makeTab('hook-tab-claude', 'hook-panel-claude', false),
      makeTab('hook-tab-antigravity', 'hook-panel-antigravity', false),
      makeTab('hook-tab-cursor', 'hook-panel-cursor', false),
    ];
    const panels: MockPanel[] = [
      { id: 'hook-panel-generic', hidden: false },
      { id: 'hook-panel-claude', hidden: true },
      { id: 'hook-panel-antigravity', hidden: true },
      { id: 'hook-panel-cursor', hidden: true },
    ];
    const root = {
      querySelectorAll(selector: string) {
        if (selector === '[role="tab"]') return tabs;
        if (selector === '[role="tabpanel"]') return panels;
        return [];
      },
    };

    const documentStub = {
      documentElement: { classList: { add: () => {} } },
      hidden: false,
      addEventListener: () => {},
      querySelectorAll(selector: string) {
        if (selector === '[data-tabs]') return [root];
        return [];
      },
    };

    const context = vm.createContext({
      window: {
        isSecureContext: true,
        location: { pathname: '/getting-started' },
        matchMedia: () => ({ matches: true }),
        addEventListener: () => {},
      },
      document: documentStub,
      navigator: {},
      setTimeout: () => 0,
    });
    vm.runInContext(MAIN_JS, context);

    // Click Claude Code tab
    tabs[1]!.listeners.click?.forEach((fn) => fn());
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false', 'false']);
    expect(panels.map((p) => p.hidden)).toEqual([true, false, true, true]);

    // ArrowRight moves to Antigravity and focuses it
    let prevented = false;
    tabs[1]!.listeners.keydown?.forEach((fn) =>
      fn({ key: 'ArrowRight', preventDefault: () => { prevented = true; } }),
    );
    expect(prevented).toBe(true);
    expect(tabs[2]!.getAttribute('aria-selected')).toBe('true');
    expect(tabs[2]!.focused).toBe(true);
    expect(panels[2]!.hidden).toBe(false);

    // End moves to Cursor; Home moves back to Generic
    tabs[2]!.listeners.keydown?.forEach((fn) => fn({ key: 'End', preventDefault: () => {} }));
    expect(tabs[3]!.getAttribute('aria-selected')).toBe('true');
    expect(panels[3]!.hidden).toBe(false);

    tabs[3]!.listeners.keydown?.forEach((fn) => fn({ key: 'Home', preventDefault: () => {} }));
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('true');
    expect(panels[0]!.hidden).toBe(false);
  });
});
