import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

/**
 * Confidence ceiling applied when a generated test bypasses the @subject
 * barrier (e.g. imports the implementation by absolute path or reads it via fs).
 * Strictly below DEFAULT_GATE_CONFIDENCE (0.8) so a bypassed test reports as a
 * warning but can never block a build.
 */
export const BARRIER_BYPASS_CONFIDENCE_CAP = 0.5;

export type ImportViolationKind =
  | 'absolute-import'
  | 'file-url-import'
  | 'parent-escape-import'
  | 'dynamic-import'
  | 'fs-subject-read';

export interface ImportViolation {
  kind: ImportViolationKind;
  specifier: string;
  message: string;
}

export interface ImportLintInput {
  testCode: string;
  /** The sandbox alias the test is allowed to import (e.g. '@subject', '@target', '@cli'). */
  allowedSpecifier: string;
  /** Optional absolute path to the subject under test (file or directory), used to flag direct fs reads. */
  subjectPath?: string;
  /** True when subjectPath is a directory (e2e-http / e2e-browser / e2e-cli appDir). */
  subjectIsDir?: boolean;
  /** Working directory of the test runner (used to resolve relative fs read paths). */
  cwd?: string;
  /** Directory where the generated test file executes (used to resolve `new URL(rel, import.meta.url)`). */
  testFileDir?: string;
}

const WINDOWS_DRIVE_RE = /^[A-Za-z]:[\\/]/;
const UNC_PATH_RE = /^\\\\/;
const FS_READ_METHODS = new Set(['readFileSync', 'readFile', 'createReadStream', 'open']);
const VI_MODULE_LOADERS = new Set(['importActual', 'importMock', 'mock', 'doMock', 'unmock', 'doUnmock']);

/**
 * Structural barrier lint for generated tests. Inspects the TypeScript AST for
 * module specifiers or filesystem reads that could bypass the `@subject` /
 * `@target` / `@cli` sandbox alias (absolute POSIX/Windows paths, `file://`
 * URLs, `../` escapes, dynamic `import()`/`require()`, and `fs` reads of the
 * subject path).
 */
export function importBarrierLint(input: ImportLintInput): ImportViolation[] {
  const sf = ts.createSourceFile(
    'generated.test.ts',
    input.testCode,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TS,
  );

  const violations: ImportViolation[] = [];
  const seen = new Set<string>();
  const normalizedSubject = input.subjectPath ? stripTrailingSlash(normalizeFsPath(input.subjectPath)) : undefined;
  const normalizedCwd = input.cwd ? stripTrailingSlash(normalizeFsPath(input.cwd)) : undefined;
  const normalizedTestFileDir = input.testFileDir
    ? stripTrailingSlash(normalizeFsPath(input.testFileDir))
    : undefined;

  const record = (v: ImportViolation): void => {
    const key = `${v.kind}\0${v.specifier}`;
    if (seen.has(key)) return;
    seen.add(key);
    violations.push(v);
  };

  const checkSpecifier = (specifier: string, isDynamic: boolean): void => {
    const violationKind = classifyDisallowedSpecifier(specifier, input.allowedSpecifier);
    if (!violationKind) return;

    const kind: ImportViolationKind = isDynamic ? 'dynamic-import' : violationKind;
    const verb = isDynamic ? 'dynamic import/require' : 'import';
    record({
      kind,
      specifier,
      message: `barrier bypass detected: ${verb} "${specifier}" bypasses ${input.allowedSpecifier}`,
    });
  };

  const visit = (node: ts.Node): void => {
    // Static: import ... from '<spec>'
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      checkSpecifier(node.moduleSpecifier.text, false);
    }

    // Static: export ... from '<spec>'
    if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      checkSpecifier(node.moduleSpecifier.text, false);
    }

    // Static: import x = require('<spec>')
    if (ts.isExternalModuleReference(node) && ts.isStringLiteralLike(node.expression)) {
      checkSpecifier(node.expression.text, false);
    }

    // Dynamic: import('<spec>')
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length >= 1
    ) {
      const arg = extractStaticString(node.arguments[0]!);
      if (arg !== undefined) checkSpecifier(arg, true);
    }

    // Dynamic: require('<spec>')
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'require' &&
      node.arguments.length >= 1
    ) {
      const arg = extractStaticString(node.arguments[0]!);
      if (arg !== undefined) checkSpecifier(arg, true);
    }

    // Vitest loaders: vi.importActual('<spec>'), vi.mock('<spec>'), etc.
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === 'vi' &&
      VI_MODULE_LOADERS.has(node.expression.name.text) &&
      node.arguments.length >= 1
    ) {
      const arg = extractStaticString(node.arguments[0]!);
      if (arg !== undefined) checkSpecifier(arg, true);
    }

    // Filesystem read of subjectPath: readFileSync(subjectPath), fs.readFile(subjectPath), etc.
    if (normalizedSubject && ts.isCallExpression(node) && isFsReadCall(node) && node.arguments.length >= 1) {
      const rawPath = extractFsPathArg(node.arguments[0]!, normalizedTestFileDir);
      if (
        rawPath !== undefined &&
        matchesSubjectPath(rawPath, normalizedSubject, {
          subjectIsDir: input.subjectIsDir ?? false,
          cwd: normalizedCwd,
        })
      ) {
        record({
          kind: 'fs-subject-read',
          specifier: rawPath,
          message: `barrier bypass detected: filesystem read of "${rawPath}" accesses subject directly instead of ${input.allowedSpecifier}`,
        });
      }
    }

    node.forEachChild(visit);
  };

  visit(sf);
  return violations;
}

function classifyDisallowedSpecifier(
  specifier: string,
  allowedSpecifier: string,
): Exclude<ImportViolationKind, 'dynamic-import' | 'fs-subject-read'> | undefined {
  if (specifier === allowedSpecifier) return undefined;

  if (/^file:/i.test(specifier)) return 'file-url-import';
  if (
    specifier.startsWith('/') ||
    specifier.startsWith('~') ||
    WINDOWS_DRIVE_RE.test(specifier) ||
    UNC_PATH_RE.test(specifier)
  ) {
    return 'absolute-import';
  }

  // Relative specifiers: allow paths that stay inside the temp work directory
  // (e.g. './helper.js'), flag any path that escapes via '..'.
  if (specifier.startsWith('.')) {
    const posixSpec = specifier.replace(/\\/g, '/');
    const resolved = posix.resolve('/work', posixSpec);
    if (resolved === '/work' || resolved.startsWith('/work/')) return undefined;
    return 'parent-escape-import';
  }

  // Bare package specifiers (vitest, fast-check, @playwright/test, node:assert, etc.)
  return undefined;
}

function extractStaticString(expr: ts.Expression): string | undefined {
  if (ts.isStringLiteralLike(expr)) return expr.text;
  return undefined;
}

function isFsReadCall(node: ts.CallExpression): boolean {
  if (ts.isIdentifier(node.expression)) {
    return FS_READ_METHODS.has(node.expression.text);
  }
  if (ts.isPropertyAccessExpression(node.expression)) {
    return FS_READ_METHODS.has(node.expression.name.text);
  }
  return false;
}

/**
 * Extract a literal path from a direct string argument, `new URL('file://...')`,
 * `new URL(rel, import.meta.url)`, or `fileURLToPath(...)`.
 */
function extractFsPathArg(
  expr: ts.Expression,
  normalizedTestFileDir: string | undefined,
): string | undefined {
  const direct = extractStaticString(expr);
  if (direct !== undefined) return direct;

  if (ts.isNewExpression(expr) && ts.isIdentifier(expr.expression) && expr.expression.text === 'URL') {
    const first = expr.arguments?.[0];
    const second = expr.arguments?.[1];
    if (!first) return undefined;
    const firstStr = extractStaticString(first);
    if (firstStr === undefined) return undefined;

    if (/^file:\/\//i.test(firstStr)) return firstStr;
    if (!second) return undefined;

    if (isImportMetaUrl(second)) {
      return normalizedTestFileDir
        ? resolveAgainstCwd(normalizeFsPath(firstStr), normalizedTestFileDir)
        : undefined;
    }

    const baseStr = extractStaticString(second);
    if (baseStr !== undefined && /^file:\/\//i.test(baseStr)) {
      try {
        return new URL(firstStr, baseStr).href;
      } catch {
        return undefined;
      }
    }
    return undefined;
  }

  if (ts.isCallExpression(expr) && expr.arguments.length >= 1) {
    const name = ts.isIdentifier(expr.expression)
      ? expr.expression.text
      : ts.isPropertyAccessExpression(expr.expression)
        ? expr.expression.name.text
        : undefined;
    if (name === 'fileURLToPath') {
      return extractFsPathArg(expr.arguments[0]!, normalizedTestFileDir);
    }
  }

  return undefined;
}

function isImportMetaUrl(expr: ts.Expression): boolean {
  return (
    ts.isPropertyAccessExpression(expr) &&
    expr.name.text === 'url' &&
    ts.isMetaProperty(expr.expression) &&
    expr.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
    expr.expression.name.text === 'meta'
  );
}

function normalizeFsPath(raw: string): string {
  let p = raw;
  if (/^file:\/\//i.test(p)) {
    try {
      p = fileURLToPath(p);
    } catch {
      // Keep raw string if malformed URL.
    }
  }
  // Normalize separators and collapse redundant segments.
  const slashNorm = p.replace(/\\/g, '/');
  if (WINDOWS_DRIVE_RE.test(slashNorm)) {
    const drive = slashNorm.slice(0, 2).toLowerCase();
    return drive + posix.normalize(slashNorm.slice(2));
  }
  return posix.normalize(slashNorm);
}

function stripTrailingSlash(p: string): string {
  return p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p;
}

function isAbsoluteFsPath(p: string): boolean {
  return p.startsWith('/') || WINDOWS_DRIVE_RE.test(p) || UNC_PATH_RE.test(p);
}

function resolveAgainstCwd(normArg: string, normalizedCwd: string): string {
  if (WINDOWS_DRIVE_RE.test(normalizedCwd)) {
    const drive = normalizedCwd.slice(0, 2);
    return drive + posix.resolve(normalizedCwd.slice(2), normArg);
  }
  return posix.resolve(normalizedCwd, normArg);
}

function matchesSubjectPath(
  rawArg: string,
  normalizedSubject: string,
  opts: { subjectIsDir: boolean; cwd?: string },
): boolean {
  let normArg = normalizeFsPath(rawArg);
  if (!isAbsoluteFsPath(normArg) && opts.cwd) {
    normArg = resolveAgainstCwd(normArg, opts.cwd);
  }
  normArg = stripTrailingSlash(normArg);

  if (opts.subjectIsDir) {
    return normArg === normalizedSubject || normArg.startsWith(`${normalizedSubject}/`);
  }
  return normArg === normalizedSubject;
}
