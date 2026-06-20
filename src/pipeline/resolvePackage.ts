import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';

/** A package resolved to the two files the wild-harness unit path needs. */
export interface ResolvedPackage {
  /** Runtime entry that `@subject` aliases to at judge time. */
  impl: string;
  /** The `.d.ts` the façade is built from. */
  types: string;
}

interface ExportsConditions {
  import?: ExportsValue;
  require?: ExportsValue;
  default?: ExportsValue;
  node?: ExportsValue;
  types?: ExportsValue;
}
type ExportsValue = string | ExportsConditions;

interface PackageJson {
  main?: string;
  module?: string;
  types?: string;
  typings?: string;
  exports?: string | Record<string, ExportsValue>;
}

/**
 * Resolve an installed package directory to a `{ impl, types }` target: the
 * runtime entry (from `exports['.']` / `module` / `main`) and the type
 * declarations (from the `exports` types condition / `types` / `typings` / an
 * adjacent `<entry>.d.ts`). When no `.d.ts` resolves, the runtime entry itself
 * is used as the type source: {@link generateFacade} reads it via `allowJs`
 * (JSDoc types when present, otherwise inferred), so untyped JS packages become
 * reachable. Returns null only when no runtime entry resolves at all.
 */
export function resolvePackageTarget(packageDir: string): ResolvedPackage | null {
  const pkgPath = join(packageDir, 'package.json');
  if (!existsSync(pkgPath)) return null;
  let pkg: PackageJson;
  try {
    pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as PackageJson;
  } catch {
    return null;
  }

  const impl = resolveRuntime(packageDir, pkg);
  if (!impl) return null;
  const types = resolveTypes(packageDir, pkg, impl);
  // A namespace-default entry (e.g. query-string) hides the functions behind the
  // default export; retarget to the sub-module where they are named exports.
  return retargetNamespaceDefault(types) ?? { impl, types };
}

/**
 * If `typesPath` is a pure namespace-default barrel (`import * as X from './sub';
 * export default X;`), resolve `./sub` to its `.d.ts` + runtime `.js` so the
 * functions are reachable as named exports. Returns null otherwise.
 */
function retargetNamespaceDefault(typesPath: string): ResolvedPackage | null {
  let text: string;
  try {
    text = readFileSync(typesPath, 'utf8');
  } catch {
    return null;
  }
  const sf = ts.createSourceFile('entry.d.ts', text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const namespaceImports = new Map<string, string>(); // local name -> module specifier
  let defaultName: string | undefined;
  sf.forEachChild((node) => {
    if (
      ts.isImportDeclaration(node) &&
      node.importClause?.namedBindings &&
      ts.isNamespaceImport(node.importClause.namedBindings) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      namespaceImports.set(node.importClause.namedBindings.name.text, node.moduleSpecifier.text);
    } else if (ts.isExportAssignment(node) && !node.isExportEquals && ts.isIdentifier(node.expression)) {
      defaultName = node.expression.text;
    }
  });

  const spec = defaultName ? namespaceImports.get(defaultName) : undefined;
  if (!spec) return null;
  const subTypes = resolveSiblingDts(typesPath, spec);
  if (!subTypes) return null;
  const subImpl = subTypes.replace(/\.d\.ts$/, '.js');
  if (!existsSync(subImpl)) return null;
  return { impl: subImpl, types: subTypes };
}

/** Resolve a relative module specifier (from `entryPath`) to an existing `.d.ts`. */
function resolveSiblingDts(entryPath: string, spec: string): string | undefined {
  const base = resolve(dirname(entryPath), spec);
  const candidates = [base.replace(/\.(c|m)?js$/, '.d.ts'), `${base}.d.ts`, join(base, 'index.d.ts')];
  return candidates.find((c) => c.endsWith('.d.ts') && existsSync(c));
}

/** The `.` export's condition object (or string), or undefined. */
function entryConditions(pkg: PackageJson): ExportsValue | undefined {
  const e = pkg.exports;
  if (e === undefined) return undefined;
  if (typeof e === 'string') return e;
  if (e['.'] !== undefined) return e['.'];
  // A bare condition map with no subpaths.
  if (e.import || e.require || e.default || e.types) return e as ExportsValue;
  return undefined;
}

function pickRuntime(cond: ExportsValue | undefined): string | undefined {
  if (cond === undefined) return undefined;
  if (typeof cond === 'string') return cond;
  const v = cond.import ?? cond.require ?? cond.default ?? cond.node;
  return typeof v === 'string' ? v : pickRuntime(v);
}

function pickTypes(cond: ExportsValue | undefined): string | undefined {
  if (cond === undefined || typeof cond === 'string') return undefined;
  if (typeof cond.types === 'string') return cond.types;
  return pickTypes(cond.import) ?? pickTypes(cond.require) ?? pickTypes(cond.default);
}

function resolveRuntime(dir: string, pkg: PackageJson): string | undefined {
  const cond = entryConditions(pkg);
  const rel = pickRuntime(cond) ?? pkg.module ?? pkg.main ?? 'index.js';
  const abs = resolve(dir, rel);
  if (existsSync(abs)) return abs;
  const fallback = resolve(dir, 'index.js');
  return existsSync(fallback) ? fallback : undefined;
}

function resolveTypes(dir: string, pkg: PackageJson, impl: string): string {
  const cond = entryConditions(pkg);
  const rel = pickTypes(cond) ?? pkg.types ?? pkg.typings;
  if (rel) {
    const abs = resolve(dir, rel);
    if (existsSync(abs)) return abs;
  }
  // A `.d.ts` sitting next to the runtime entry (a very common layout).
  const sibling = impl.replace(/\.(c|m)?js$/, '.d.ts');
  if (sibling !== impl && existsSync(sibling)) return sibling;
  // No `.d.ts`: fall back to the runtime entry itself. generateFacade reads JS
  // via allowJs (JSDoc types when present, else inferred), so untyped packages
  // are reachable. If the JS exposes no declarations, generateFacade throws and
  // the caller records the package as unreachable, exactly as before.
  return impl;
}
