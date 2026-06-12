import ts from 'typescript';

/** One parameter of an exported function, as written in the façade `.d.ts`. */
export interface ExtractedParam {
  name: string;
  /** Type as written in the declaration (e.g. `number`, `readonly number[]`). */
  type: string;
  optional: boolean;
}

/** JSDoc carried on the declaration (the only prose the façade exposes). */
export interface ExtractedJsDoc {
  /** Leading description text (the comment body, without tags). */
  summary?: string;
  /** `@throws` comments. A non-empty list means the function is partial. */
  throws: string[];
  /** `@returns` comment. */
  returns?: string;
  /** `@param name -> comment`. */
  params: Record<string, string>;
}

/** A structured view of one exported function signature from the façade. */
export interface ExtractedSignature {
  name: string;
  params: ExtractedParam[];
  /** Return type as written; undefined only if the emitter omitted it. */
  returnType?: string;
  jsdoc: ExtractedJsDoc;
  /** Declared as `function f()` vs `const f = (...) => ...`. */
  form: 'function' | 'const';
  /** True when the façade lists more than one call signature for this name. */
  hasOverloads: boolean;
}

/**
 * Extract the exported function signatures from a façade `.d.ts` string (the
 * body-stripped public contract from {@link generateFacade}). This reads only the
 * declaration, never the implementation body, so the spec engine stays oracle-
 * independent by construction.
 */
export function extractSignatures(facadeDts: string): ExtractedSignature[] {
  const sf = ts.createSourceFile(
    'facade.d.ts',
    facadeDts,
    ts.ScriptTarget.ES2022,
    /* setParentNodes */ true,
    ts.ScriptKind.TS,
  );

  // Overloads appear as multiple bodyless FunctionDeclarations with the same name.
  const fnNameCounts = new Map<string, number>();
  sf.forEachChild((node) => {
    if (ts.isFunctionDeclaration(node) && node.name) {
      fnNameCounts.set(node.name.text, (fnNameCounts.get(node.name.text) ?? 0) + 1);
    }
  });

  const seen = new Set<string>();
  const out: ExtractedSignature[] = [];
  sf.forEachChild((node) => {
    const sig = readSignature(node, sf, fnNameCounts);
    if (sig && !seen.has(sig.name)) {
      seen.add(sig.name);
      out.push(sig);
    }
  });
  return out;
}

/** Extract the single signature named `unit`; throws if absent. */
export function extractUnitSignature(facadeDts: string, unit: string): ExtractedSignature {
  const all = extractSignatures(facadeDts);
  const match = all.find((s) => s.name === unit);
  if (!match) {
    const names = all.map((s) => s.name).join(', ') || '(none)';
    throw new Error(`no exported function named "${unit}" in the façade; found: ${names}`);
  }
  return match;
}

function readSignature(
  node: ts.Node,
  sf: ts.SourceFile,
  fnNameCounts: Map<string, number>,
): ExtractedSignature | undefined {
  if (ts.isFunctionDeclaration(node) && node.name) {
    return {
      name: node.name.text,
      params: node.parameters.map((p) => readParam(p, sf)),
      returnType: node.type ? typeText(node.type, sf) : undefined,
      jsdoc: readJsDoc(node),
      form: 'function',
      hasOverloads: (fnNameCounts.get(node.name.text) ?? 0) > 1,
    };
  }
  // `export declare const f: (a: T) => U;` (the call signature is the const's type).
  if (ts.isVariableStatement(node)) {
    const decl = node.declarationList.declarations[0];
    if (decl && ts.isIdentifier(decl.name) && decl.type && ts.isFunctionTypeNode(decl.type)) {
      return {
        name: decl.name.text,
        params: decl.type.parameters.map((p) => readParam(p, sf)),
        returnType: typeText(decl.type.type, sf),
        jsdoc: readJsDoc(node),
        form: 'const',
        hasOverloads: false,
      };
    }
  }
  return undefined;
}

function readParam(p: ts.ParameterDeclaration, sf: ts.SourceFile): ExtractedParam {
  return {
    name: ts.isIdentifier(p.name) ? p.name.text : p.name.getText(sf),
    type: p.type ? typeText(p.type, sf) : 'unknown',
    optional: p.questionToken !== undefined || p.initializer !== undefined,
  };
}

function typeText(type: ts.TypeNode, sf: ts.SourceFile): string {
  return type.getText(sf).replace(/\s+/g, ' ').trim();
}

function readJsDoc(node: ts.Node): ExtractedJsDoc {
  const throws: string[] = [];
  const params: Record<string, string> = {};
  let returns: string | undefined;
  let summary: string | undefined;

  const jsDocs = (node as { jsDoc?: ts.JSDoc[] }).jsDoc;
  if (jsDocs && jsDocs.length > 0) {
    const text = ts.getTextOfJSDocComment(jsDocs[jsDocs.length - 1]!.comment);
    if (text && text.trim()) summary = text.trim();
  }

  for (const tag of ts.getJSDocTags(node)) {
    const name = tag.tagName.text.toLowerCase();
    const comment = ts.getTextOfJSDocComment(tag.comment)?.trim();
    if (name === 'throws' || name === 'throw' || name === 'exception') {
      throws.push(comment ?? '');
    } else if ((name === 'returns' || name === 'return') && comment) {
      returns = comment;
    } else if (name === 'param' && ts.isJSDocParameterTag(tag) && comment) {
      params[tag.name.getText()] = comment;
    }
  }
  return { summary, throws, returns, params };
}
