import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

// Reject path separators, whitespace, and ASCII control characters (including NUL).
// eslint-disable-next-line no-control-regex
const UNSAFE_UNIT_CHAR_RE = /[\s/\\\u0000-\u001f\u007f]/;

/**
 * Validate that a unit name is a single safe path segment. Rejects path
 * separators, whitespace, control characters, `.`, and `..` while allowing
 * member/identifier characters such as `#` (`Container#push`) and `$` (`$parse`).
 */
export function assertSafeUnitName(unit: string): void {
  if (!unit || unit === '.' || unit === '..' || UNSAFE_UNIT_CHAR_RE.test(unit)) {
    throw new Error(
      `invalid unit name "${unit}": must be a single path segment without separators, whitespace, control characters, "." or ".."`,
    );
  }
}

/**
 * Resolve `relPath` against `root` and verify the resolved path stays strictly
 * inside `root`. Throws if `relPath` escapes `root` via `..`, an absolute path,
 * or resolves to `root` itself.
 */
export function resolveInside(root: string, relPath: string): string {
  const resolvedRoot = resolve(root);
  const resolvedTarget = resolve(resolvedRoot, relPath);
  const rel = relative(resolvedRoot, resolvedTarget);
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error(`path "${relPath}" escapes root directory "${resolvedRoot}"`);
  }
  return resolvedTarget;
}

/**
 * Atomically write `content` to `filePath` by writing a sibling temp file in
 * the same directory and renaming it into place.
 */
export async function atomicWriteFile(filePath: string, content: string): Promise<void> {
  const dir = dirname(filePath);
  const tmpPath = join(dir, `.${basename(filePath)}.${process.pid}.${randomUUID()}.tmp`);
  await writeFile(tmpPath, content, 'utf8');
  try {
    await rename(tmpPath, filePath);
  } catch (err) {
    await rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}
