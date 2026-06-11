import ts from 'typescript';
import { spliceRange } from './source.js';
import type { Mutant, MutationEngine, MutationInput } from './types.js';

/** Relational operators each mutate to the other three (boundary + negation). */
const RELATIONAL = ['<', '<=', '>', '>='];

/** Equality operators swap to their negation. */
const EQUALITY: Record<string, string[]> = {
  '==': ['!='],
  '!=': ['=='],
  '===': ['!=='],
  '!==': ['==='],
};

/** Arithmetic operators swap to a counterpart. */
const ARITHMETIC: Record<string, string[]> = {
  '+': ['-'],
  '-': ['+'],
  '*': ['/'],
  '/': ['*'],
  '%': ['*'],
};

/** Logical operators swap. */
const LOGICAL: Record<string, string[]> = {
  '&&': ['||'],
  '||': ['&&'],
};

function replacementsFor(op: string): { name: string; to: string }[] {
  if (RELATIONAL.includes(op)) {
    return RELATIONAL.filter((o) => o !== op).map((to) => ({ name: 'RelationalOperator', to }));
  }
  if (op in EQUALITY) return EQUALITY[op]!.map((to) => ({ name: 'EqualityOperator', to }));
  if (op in ARITHMETIC) return ARITHMETIC[op]!.map((to) => ({ name: 'ArithmeticOperator', to }));
  if (op in LOGICAL) return LOGICAL[op]!.map((to) => ({ name: 'LogicalOperator', to }));
  return [];
}

/**
 * A zero-dependency mutation engine over the TypeScript compiler API (already a
 * runtime dep). It covers the high-signal operator classes — relational,
 * equality, arithmetic, logical, and boolean-literal flips — enough to expand
 * the benchmark corpus when the Stryker engine is not installed. Deterministic:
 * the same source always yields the same mutants in the same order.
 */
export class BuiltinMutationEngine implements MutationEngine {
  async mutate(input: MutationInput): Promise<Mutant[]> {
    const sf = ts.createSourceFile(
      input.filePath,
      input.source,
      ts.ScriptTarget.ES2022,
      true,
      ts.ScriptKind.TS,
    );
    const mutants: Mutant[] = [];
    let counter = 0;

    const emit = (start: number, end: number, operator: string, to: string): void => {
      const startLine = sf.getLineAndCharacterOfPosition(start).line + 1;
      const endLine = sf.getLineAndCharacterOfPosition(end).line + 1;
      mutants.push({
        id: `m${counter++}`,
        operator,
        location: { startLine, endLine },
        mutatedSource: spliceRange(input.source, start, end, to),
      });
    };

    const visit = (node: ts.Node): void => {
      if (ts.isBinaryExpression(node)) {
        const token = node.operatorToken;
        const op = input.source.slice(token.getStart(sf), token.getEnd());
        for (const { name, to } of replacementsFor(op)) {
          emit(token.getStart(sf), token.getEnd(), name, to);
        }
      } else if (node.kind === ts.SyntaxKind.TrueKeyword) {
        emit(node.getStart(sf), node.getEnd(), 'BooleanLiteral', 'false');
      } else if (node.kind === ts.SyntaxKind.FalseKeyword) {
        emit(node.getStart(sf), node.getEnd(), 'BooleanLiteral', 'true');
      }
      node.forEachChild(visit);
    };
    visit(sf);

    return mutants;
  }
}
