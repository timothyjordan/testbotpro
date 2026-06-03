import { spawn } from 'node:child_process';
import { extractCodeBlock } from '../extract.js';
import { buildUserContent, loadSystemPrompt } from '../prompts.js';
import type { GenerationRequest, GenerationResult, TestGenerator } from '../types.js';

export interface CommandRunResult {
  stdout: string;
  stderr: string;
  code: number;
}

/** Runs a shell command, pipes `input` to stdin, resolves with its output. */
export type CommandRunner = (command: string, input: string) => Promise<CommandRunResult>;

export interface CommandGeneratorOptions {
  /** A shell command that reads the prompt on stdin and prints the test on stdout. */
  command: string;
  /** Injectable for tests; defaults to a child_process spawn. */
  runner?: CommandRunner;
}

/**
 * The ultimate model-agnostic escape hatch: shell out to ANY model CLI the user
 * configures. The full black-box prompt (system + user) is written to the
 * command's stdin; whatever it prints to stdout is parsed as the test file. Lets
 * CI use a model we never integrated, with no code change here.
 */
export class CommandGenerator implements TestGenerator {
  constructor(private readonly opts: CommandGeneratorOptions) {}

  async generate(req: GenerationRequest): Promise<GenerationResult> {
    const prompt = `${loadSystemPrompt(req.mode)}\n\n${buildUserContent(req)}`;
    const run = this.opts.runner ?? defaultRunner;
    const { stdout, stderr, code } = await run(this.opts.command, prompt);
    if (code !== 0) {
      throw new Error(`generation command exited ${code}: ${stderr.trim().slice(0, 500)}`);
    }
    return { mode: req.mode, unit: req.unit, testCode: extractCodeBlock(stdout), raw: stdout };
  }
}

const defaultRunner: CommandRunner = (command, input) =>
  new Promise((resolvePromise) => {
    const child = spawn(command, { shell: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    child.on('error', (err) => resolvePromise({ stdout, stderr: String(err), code: 1 }));
    child.on('close', (code) => resolvePromise({ stdout, stderr, code: code ?? 0 }));
    child.stdin.end(input);
  });
