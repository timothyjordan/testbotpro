import { basename } from 'node:path';
import type { LanguageAdapter } from './types.js';
import { typescriptAdapter } from './typescript.js';

export const DEFAULT_LANGUAGE_ID = typescriptAdapter.id;

const adapters = new Map<string, LanguageAdapter>([[typescriptAdapter.id, typescriptAdapter]]);

/** Register (or replace) a language adapter by its id. */
export function registerLanguageAdapter(adapter: LanguageAdapter): void {
  adapters.set(adapter.id, adapter);
}

/** Remove a registered language adapter by id (primarily for test cleanup). */
export function unregisterLanguageAdapter(id: string): void {
  if (id === DEFAULT_LANGUAGE_ID) {
    throw new Error(`Cannot unregister the default "${DEFAULT_LANGUAGE_ID}" language adapter.`);
  }
  adapters.delete(id);
}

/** List all currently registered language adapters. */
export function listLanguageAdapters(): readonly LanguageAdapter[] {
  return [...adapters.values()];
}

/** Look up a language adapter by id, throwing an actionable error if unknown. */
export function getLanguageAdapter(id: string): LanguageAdapter {
  const adapter = adapters.get(id);
  if (!adapter) {
    const supported = [...adapters.keys()].join(', ');
    throw new Error(
      `Unknown language adapter "${id}". Supported unit/property languages: ${supported}. ` +
        `End-to-end modes (e2e-http, e2e-browser, e2e-cli) work with any language.`,
    );
  }
  return adapter;
}

/**
 * Resolve a language adapter from an explicit `language` id or a source
 * `filePath` extension. Compound extensions (such as `.d.ts`) are matched
 * before shorter suffixes (`.ts`). Defaults to `'typescript'` when neither
 * `language` nor `filePath` is given.
 */
export function resolveLanguageAdapter(opts: {
  language?: string;
  filePath?: string;
}): LanguageAdapter {
  if (opts.language) return getLanguageAdapter(opts.language);
  if (!opts.filePath) return getLanguageAdapter(DEFAULT_LANGUAGE_ID);

  const lowerName = basename(opts.filePath).toLowerCase();
  let best: { adapter: LanguageAdapter; extLen: number } | undefined;

  for (const adapter of adapters.values()) {
    for (const ext of adapter.extensions) {
      const lowerExt = ext.toLowerCase();
      if (lowerName.endsWith(lowerExt) && (!best || lowerExt.length > best.extLen)) {
        best = { adapter, extLen: lowerExt.length };
      }
    }
  }

  if (best) return best.adapter;

  const dot = lowerName.lastIndexOf('.');
  const extDisplay = dot >= 0 ? lowerName.slice(dot) : '(no extension)';
  const supported = [...adapters.keys()].join(', ');
  throw new Error(
    `Unsupported unit target extension "${extDisplay}" for "${opts.filePath}". ` +
      `Supported unit/property languages: ${supported}. ` +
      `For other languages, use end-to-end modes (e2e-http, e2e-browser, e2e-cli) or see CONTRIBUTING.md to add a language adapter.`,
  );
}
