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

/**
 * How a unit is reached from the `@subject` import. A top-level function is
 * imported directly; a member lives on a container the test must construct or
 * dereference. This lets a generator (or the study sweep) target the surface
 * inside packages whose entry is an object, class, or namespace rather than a
 * set of bare functions.
 */
export interface AccessPath {
  kind: 'function' | 'object-method' | 'class-instance' | 'class-static' | 'namespace';
  /** The exported container the member lives on. Absent for top-level functions. */
  container?: string;
  /** The member name on the container. Absent for top-level functions. */
  member?: string;
  /** True when the container is the module's default export. */
  isDefault?: boolean;
}

/** A structured view of one callable unit from the façade. */
export interface ExtractedSignature {
  /**
   * Unique unit key. A top-level function is its bare name; a member is
   * qualified: `Container.static`, `Container#instanceMethod`, `obj.method`, or
   * `ns.fn`. The `access` field carries the structured form.
   */
  name: string;
  params: ExtractedParam[];
  /** Return type as written; undefined only if the emitter omitted it. */
  returnType?: string;
  jsdoc: ExtractedJsDoc;
  /** Declared as `function f()` vs `const f = (...) => ...`. */
  form: 'function' | 'const';
  /** True when the façade lists more than one call signature for this name. */
  hasOverloads: boolean;
  /** How to reach this unit from `@subject`. */
  access: AccessPath;
}

/**
 * Extract the callable units from a façade `.d.ts` string (the body-stripped
 * public contract from {@link generateFacade}). Reads only declarations, never
 * an implementation body, so the spec engine stays oracle-independent by
 * construction. Beyond top-level functions, this also reaches methods on an
 * exported object, class (instance + static), or namespace, so packages whose
 * entry is a container rather than bare functions are targetable.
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
  let defaultIdent: string | undefined;
  sf.forEachChild((node) => {
    if (ts.isFunctionDeclaration(node) && node.name) {
      fnNameCounts.set(node.name.text, (fnNameCounts.get(node.name.text) ?? 0) + 1);
    }
    // `export default X` / `export = X`: remember the identifier so members on
    // that container read as `default.*` rather than the emitter's alias.
    if (ts.isExportAssignment(node) && ts.isIdentifier(node.expression)) {
      defaultIdent = node.expression.text;
    }
  });

  const seen = new Set<string>();
  const out: ExtractedSignature[] = [];
  sf.forEachChild((node) => {
    for (const sig of readSignatures(node, sf, fnNameCounts, defaultIdent)) {
      if (!seen.has(sig.name)) {
        seen.add(sig.name);
        out.push(sig);
      }
    }
  });
  return out;
}

/** Extract the single unit named `unit`; throws if absent. */
export function extractUnitSignature(facadeDts: string, unit: string): ExtractedSignature {
  const all = extractSignatures(facadeDts);
  const match = all.find((s) => s.name === unit);
  if (!match) {
    const names = all.map((s) => s.name).join(', ') || '(none)';
    throw new Error(`no exported unit named "${unit}" in the façade; found: ${names}`);
  }
  return match;
}

function readSignatures(
  node: ts.Node,
  sf: ts.SourceFile,
  fnNameCounts: Map<string, number>,
  defaultIdent: string | undefined,
): ExtractedSignature[] {
  // Top-level function declaration.
  if (ts.isFunctionDeclaration(node) && node.name) {
    return [
      {
        name: node.name.text,
        params: node.parameters.map((p) => readParam(p, sf)),
        returnType: node.type ? typeText(node.type, sf) : undefined,
        jsdoc: readJsDoc(node),
        form: 'function',
        hasOverloads: (fnNameCounts.get(node.name.text) ?? 0) > 1,
        access: { kind: 'function' },
      },
    ];
  }

  // `export declare class C { m(...); static s(...) }` -> one unit per method.
  if (ts.isClassDeclaration(node) && node.name) {
    const container = node.name.text;
    const isDefault = container === defaultIdent || undefined;
    const out: ExtractedSignature[] = [];
    for (const member of node.members) {
      if (!ts.isMethodDeclaration(member) || !ts.isIdentifier(member.name)) continue;
      if (hasModifier(member, ts.ModifierFlags.Private)) continue;
      const isStatic = hasModifier(member, ts.ModifierFlags.Static);
      const m = member.name.text;
      out.push({
        name: isStatic ? `${container}.${m}` : `${container}#${m}`,
        ...callableShape(member.parameters, member.type, sf),
        jsdoc: readJsDoc(member),
        form: 'function',
        hasOverloads: false,
        access: {
          kind: isStatic ? 'class-static' : 'class-instance',
          container,
          member: m,
          isDefault,
        },
      });
    }
    return out;
  }

  // `export declare namespace N { function f(...) }` -> one unit per function.
  if (ts.isModuleDeclaration(node) && node.name && node.body && ts.isModuleBlock(node.body)) {
    const container = ts.isIdentifier(node.name) ? node.name.text : node.name.text;
    const out: ExtractedSignature[] = [];
    for (const stmt of node.body.statements) {
      if (ts.isFunctionDeclaration(stmt) && stmt.name) {
        out.push({
          name: `${container}.${stmt.name.text}`,
          ...callableShape(stmt.parameters, stmt.type, sf),
          jsdoc: readJsDoc(stmt),
          form: 'function',
          hasOverloads: false,
          access: { kind: 'namespace', container, member: stmt.name.text },
        });
      }
    }
    return out;
  }

  if (ts.isVariableStatement(node)) {
    const decl = node.declarationList.declarations[0];
    if (!decl || !ts.isIdentifier(decl.name) || !decl.type) return [];

    // `export declare const f: (a: T) => U;` (the call signature is the const's type).
    if (ts.isFunctionTypeNode(decl.type)) {
      return [
        {
          name: decl.name.text,
          params: decl.type.parameters.map((p) => readParam(p, sf)),
          returnType: typeText(decl.type.type, sf),
          jsdoc: readJsDoc(node),
          form: 'const',
          hasOverloads: false,
          access: { kind: 'function' },
        },
      ];
    }

    // `export declare const obj: { m(...): T; n: (b) => U }` -> one unit per
    // callable member. Also the default-export object shape.
    if (ts.isTypeLiteralNode(decl.type)) {
      const declName = decl.name.text;
      const isDefault = declName === defaultIdent || undefined;
      const container = isDefault ? 'default' : declName;
      const out: ExtractedSignature[] = [];
      for (const member of decl.type.members) {
        const callable = readObjectMember(member, sf);
        if (!callable) continue;
        out.push({
          name: `${container}.${callable.member}`,
          params: callable.params,
          returnType: callable.returnType,
          jsdoc: callable.jsdoc,
          form: 'const',
          hasOverloads: false,
          access: { kind: 'object-method', container, member: callable.member, isDefault },
        });
      }
      return out;
    }
  }

  return [];
}

/** Params + return for a method/function node, shared across container kinds. */
function callableShape(
  params: ts.NodeArray<ts.ParameterDeclaration>,
  type: ts.TypeNode | undefined,
  sf: ts.SourceFile,
): Pick<ExtractedSignature, 'params' | 'returnType'> {
  return {
    params: params.map((p) => readParam(p, sf)),
    returnType: type ? typeText(type, sf) : undefined,
  };
}

interface ObjectMember {
  member: string;
  params: ExtractedParam[];
  returnType?: string;
  jsdoc: ExtractedJsDoc;
}

/** A callable member of an object type literal: `m(...): T` or `n: (...) => U`. */
function readObjectMember(member: ts.TypeElement, sf: ts.SourceFile): ObjectMember | undefined {
  if (!member.name || !ts.isIdentifier(member.name)) return undefined;
  const name = member.name.text;
  if (ts.isMethodSignature(member)) {
    return {
      member: name,
      params: member.parameters.map((p) => readParam(p, sf)),
      returnType: member.type ? typeText(member.type, sf) : undefined,
      jsdoc: readJsDoc(member),
    };
  }
  if (ts.isPropertySignature(member) && member.type && ts.isFunctionTypeNode(member.type)) {
    return {
      member: name,
      params: member.type.parameters.map((p) => readParam(p, sf)),
      returnType: typeText(member.type.type, sf),
      jsdoc: readJsDoc(member),
    };
  }
  return undefined;
}

function hasModifier(node: ts.HasModifiers, flag: ts.ModifierFlags): boolean {
  return (ts.getCombinedModifierFlags(node as ts.Declaration) & flag) !== 0;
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
