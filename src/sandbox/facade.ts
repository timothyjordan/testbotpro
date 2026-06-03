import ts from 'typescript';

/**
 * Generate the black-box FAÇADE the adversarial test-writer is allowed to see.
 *
 * The façade is the module's TypeScript declaration (`.d.ts`): exported
 * signatures, types, and JSDoc — with every implementation body removed. The
 * test-writer therefore cannot read the logic it is testing; its only source of
 * intended behavior is the Spec Bundle. This is the structural enforcement of
 * the product's core invariant (the oracle never comes from the code under test).
 *
 * Instruction-level "please don't look" is insufficient — bodies are physically
 * absent from what the generator receives.
 */
export function generateFacade(sourcePath: string): string {
  const options: ts.CompilerOptions = {
    declaration: true,
    emitDeclarationOnly: true,
    noEmitOnError: false,
    skipLibCheck: true,
    strict: false,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  };

  let declaration = '';
  const host = ts.createCompilerHost(options);
  host.writeFile = (fileName, text) => {
    if (fileName.endsWith('.d.ts')) declaration += text;
  };

  const program = ts.createProgram([sourcePath], options, host);
  const result = program.emit();

  declaration = declaration.trim();
  if (declaration === '') {
    const diagnostics = result.diagnostics
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
      .join('\n');
    throw new Error(
      `Could not generate a façade for ${sourcePath}. The module may have no exports.` +
        (diagnostics ? `\nCompiler diagnostics:\n${diagnostics}` : ''),
    );
  }
  return declaration;
}
