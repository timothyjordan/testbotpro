import { spawn } from 'node:child_process';
import { getLanguageAdapter } from '../../languages/registry.js';
import { extractTestCode } from '../extract.js';
import { buildUserContent, loadSystemPrompt } from '../prompts.js';
import type { GenerationRequest, GenerationResult, TestGenerator } from '../types.js';
import type { Completer } from './types.js';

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
export class CommandGenerator implements TestGenerator, Completer {
  constructor(private readonly opts: CommandGeneratorOptions) {}

  async complete(system: string, user: string): Promise<string> {
    const run = this.opts.runner ?? defaultRunner;
    const { stdout, stderr, code } = await run(this.opts.command, `${system}\n\n${user}`);
    if (code !== 0) {
      throw new Error(`generation command exited ${code}: ${stderr.trim().slice(0, 500)}`);
    }
    return stdout;
  }

  async generate(req: GenerationRequest): Promise<GenerationResult> {
    const stdout = await this.complete(loadSystemPrompt(req.mode, req.language), buildUserContent(req));
    const preferredLang = req.language ? getLanguageAdapter(req.language).codeFenceLang : 'ts';
    return { mode: req.mode, unit: req.unit, testCode: extractTestCode(stdout, preferredLang), raw: stdout };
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
