import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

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
 * adjacent `<entry>.d.ts`). Returns null when no `.d.ts` resolves, so the sweep
 * can record the package as unreachable instead of guessing.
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
  if (!types) return null;
  return { impl, types };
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

function resolveTypes(dir: string, pkg: PackageJson, impl: string): string | undefined {
  const cond = entryConditions(pkg);
  const rel = pickTypes(cond) ?? pkg.types ?? pkg.typings;
  if (rel) {
    const abs = resolve(dir, rel);
    if (existsSync(abs)) return abs;
  }
  // A `.d.ts` sitting next to the runtime entry (a very common layout).
  const sibling = impl.replace(/\.(c|m)?js$/, '.d.ts');
  if (sibling !== impl && existsSync(sibling)) return sibling;
  return undefined;
}
