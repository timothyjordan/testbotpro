import { resolve } from 'node:path';
import ts from 'typescript';

/**
 * Generate the black-box FAÇADE the adversarial test-writer is allowed to see.
 *
 * The façade is the unit's TypeScript declaration: its exported signatures,
 * types, and JSDoc, with every implementation body removed. The test-writer
 * therefore cannot read the logic it is testing; its only source of intended
 * behavior is the Spec Bundle. This is the structural enforcement of the
 * product's core invariant (the oracle never comes from the code under test).
 *
 * Scope matters as much as body-stripping. The TypeScript declaration emitter
 * walks the whole import graph, so a naive concatenation of every emitted
 * `.d.ts` hands the test-writer the entire transitive public API of a connected
 * module (in a real monorepo, often a whole package). That is not a body leak,
 * but it buries the unit under unrelated sibling exports and burns tokens. So
 * we keep only:
 *   1. the entry module's own declarations (verbatim, JSDoc preserved), and
 *   2. the TYPES those declarations reference, transitively, inlined from the
 *      other emitted `.d.ts` files.
 * Unrelated sibling runtime exports (functions, consts) and unreferenced types
 * are dropped.
 */
export function generateFacade(sourcePath: string): string {
  const options: ts.CompilerOptions = {
    declaration: true,
    emitDeclarationOnly: true,
    noEmitOnError: false,
    skipLibCheck: true,
    strict: false,
    // allowJs lets a JSDoc-typed .js file emit a declaration façade, so packages
    // shipped as .js (with or without an adjacent .d.ts) are reachable too.
    allowJs: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  };

  const emitted = new Map<string, string>();
  const host = ts.createCompilerHost(options);
  host.writeFile = (fileName, text) => {
    if (fileName.endsWith('.d.ts')) emitted.set(resolve(fileName), text);
  };

  const program = ts.createProgram([sourcePath], options, host);

  // A `.d.ts` entry is ALREADY a declaration; the emitter will not re-emit it. So
  // instead of emitting, take the program's own declaration sources (the entry
  // plus any sibling/dependency .d.ts, minus the TS default lib) as the façade
  // set. For a `.ts`/`.js` entry we emit declarations as usual.
  let result: ts.EmitResult | undefined;
  if (isDeclarationEntry(sourcePath)) {
    for (const sf of program.getSourceFiles()) {
      if (sf.isDeclarationFile && !program.isSourceFileDefaultLibrary(sf)) {
        emitted.set(resolve(sf.fileName), sf.text);
      }
    }
  } else {
    result = program.emit();
  }

  const entryText = pickEntryDeclaration(emitted, sourcePath);
  if (entryText === undefined || entryText.trim() === '') {
    const diagnostics = (result?.diagnostics ?? [])
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
      .join('\n');
    throw new Error(
      `Could not generate a façade for ${sourcePath}. The module may have no exports or no types.` +
        (diagnostics ? `\nCompiler diagnostics:\n${diagnostics}` : ''),
    );
  }

  return scopeToUnit(entryText, emitted, sourcePath).trim();
}

function isDeclarationEntry(p: string): boolean {
  return /\.d\.[cm]?ts$/.test(p);
}

/** The emitted `.d.ts` for the entry source itself (declarations sit beside the source). */
function pickEntryDeclaration(emitted: Map<string, string>, sourcePath: string): string | undefined {
  const want = resolve(sourcePath.replace(/\.(d\.)?(tsx|ts|mts|cts)$/, '.d.ts'));
  const direct = emitted.get(want);
  if (direct !== undefined) return direct;
  // Fall back to a basename-stem match, then to the sole emitted file.
  const stem = stemOf(sourcePath);
  for (const [out, text] of emitted) {
    if (stemOf(out) === stem) return text;
  }
  return emitted.size === 1 ? [...emitted.values()][0] : undefined;
}

function stemOf(p: string): string {
  const base = p.split(/[\\/]/).pop() ?? p;
  return base.replace(/\.(d\.)?(tsx|ts|mts|cts)$/, '');
}

interface NamedDeclaration {
  name: string;
  /** Declaration text including its leading JSDoc, ready to inline. */
  text: string;
  /** Usable as a TYPE (interface, type alias, enum, class, namespace). */
  isType: boolean;
  /** Type names this declaration references. */
  refs: string[];
}

/**
 * Keep the entry declarations and only the types they reach; drop sibling
 * runtime exports and unreferenced types.
 */
function scopeToUnit(
  entryText: string,
  emitted: Map<string, string>,
  sourcePath: string,
): string {
  const entryDecls = parseDeclarations(entryText);
  const entryNames = new Set(entryDecls.map((d) => d.name));

  // Index type declarations from every non-entry emitted file by name.
  const want = resolve(sourcePath.replace(/\.(d\.)?(tsx|ts|mts|cts)$/, '.d.ts'));
  const externalTypes = new Map<string, NamedDeclaration>();
  for (const [out, text] of emitted) {
    if (resolve(out) === want) continue;
    for (const decl of parseDeclarations(text)) {
      if (decl.isType && !externalTypes.has(decl.name)) externalTypes.set(decl.name, decl);
    }
  }

  // Walk the reference closure starting from the entry signatures.
  const needed = new Map<string, NamedDeclaration>();
  const queue = entryDecls.flatMap((d) => d.refs);
  while (queue.length > 0) {
    const name = queue.shift()!;
    if (entryNames.has(name) || needed.has(name)) continue;
    const decl = externalTypes.get(name);
    if (!decl) continue; // built-in (URL, Headers) or a node_modules type — leave dangling.
    needed.set(name, decl);
    queue.push(...decl.refs);
  }

  const head = stripImports(entryText);
  if (needed.size === 0) return head;
  const inlined = [...needed.values()].map((d) => d.text).join('\n\n');
  return `${head}\n\n${inlined}`;
}

/** Parse top-level declarations out of a `.d.ts` text. */
function parseDeclarations(dts: string): NamedDeclaration[] {
  const sf = ts.createSourceFile('facade.d.ts', dts, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const out: NamedDeclaration[] = [];
  sf.forEachChild((node) => {
    if (
      ts.isImportDeclaration(node) ||
      ts.isImportEqualsDeclaration(node) ||
      ts.isExportDeclaration(node)
    ) {
      return;
    }
    const names = declarationNames(node);
    if (names.length === 0) return;
    const isType =
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isEnumDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isModuleDeclaration(node);
    const refs = collectTypeRefs(node);
    const text = withLeadingJsDoc(node, dts, sf);
    for (const name of names) out.push({ name, text, isType, refs });
  });
  return out;
}

function declarationNames(node: ts.Node): string[] {
  if (
    (ts.isFunctionDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isEnumDeclaration(node) ||
      ts.isModuleDeclaration(node)) &&
    node.name &&
    ts.isIdentifier(node.name)
  ) {
    return [node.name.text];
  }
  if (ts.isVariableStatement(node)) {
    return node.declarationList.declarations
      .map((d) => (ts.isIdentifier(d.name) ? d.name.text : undefined))
      .filter((n): n is string => n !== undefined);
  }
  return [];
}

/** Type identifiers referenced anywhere inside a declaration (type positions and heritage). */
function collectTypeRefs(node: ts.Node): string[] {
  const out = new Set<string>();
  const visit = (n: ts.Node): void => {
    if (ts.isTypeReferenceNode(n)) out.add(rootEntityName(n.typeName));
    else if (ts.isExpressionWithTypeArguments(n) && ts.isIdentifier(n.expression)) {
      out.add(n.expression.text);
    }
    n.forEachChild(visit);
  };
  visit(node);
  return [...out];
}

function rootEntityName(name: ts.EntityName): string {
  return ts.isQualifiedName(name) ? rootEntityName(name.left) : name.text;
}

/** A declaration's text with its leading JSDoc comment, which carries intended behavior. */
function withLeadingJsDoc(node: ts.Node, fullText: string, sf: ts.SourceFile): string {
  const start = node.getStart(sf);
  const comments = ts.getLeadingCommentRanges(fullText, node.getFullStart()) ?? [];
  const jsdoc = comments.filter((c) => c.kind === ts.SyntaxKind.MultiLineCommentTrivia);
  const from = jsdoc.length > 0 ? jsdoc[0]!.pos : start;
  return fullText.slice(from, node.getEnd());
}

/** Remove top-level import statements; their referenced types are inlined instead. */
function stripImports(dts: string): string {
  const sf = ts.createSourceFile('facade.d.ts', dts, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const cuts: Array<[number, number]> = [];
  sf.forEachChild((node) => {
    if (ts.isImportDeclaration(node) || ts.isImportEqualsDeclaration(node)) {
      cuts.push([node.getStart(sf), node.getEnd()]);
    }
  });
  let out = dts;
  for (const [s, e] of cuts.sort((a, b) => b[0] - a[0])) out = out.slice(0, s) + out.slice(e);
  return out.replace(/\n{3,}/g, '\n\n').trim();
}
