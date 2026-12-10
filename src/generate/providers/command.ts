import { spawn } from 'node:child_process';
import { getLanguageAdapter } from '../../languages/registry.js';
import {
  exitCodeFromClose,
  signalChild,
  trackChildProcess,
  untrackChildProcess,
} from '../../sandbox/processUtils.js';
import { extractTestCode } from '../extract.js';
import { buildUserContent, loadSystemPrompt } from '../prompts.js';
import type { GenerationRequest, GenerationResult, TestGenerator } from '../types.js';
import type { Completer } from './types.js';

const DEFAULT_COMMAND_TIMEOUT_MS = 300_000;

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
  /** Max time to wait for the command in ms when using the default runner. Default 300_000. */
  timeoutMs?: number;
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
    const run = this.opts.runner ?? createDefaultRunner(this.opts.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS);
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

function createDefaultRunner(timeoutMs: number): CommandRunner {
  return (command, input) =>
    new Promise((resolvePromise) => {
      const detached = process.platform !== 'win32';
      const child = spawn(command, { shell: true, detached });
      trackChildProcess(child, detached);
      let stdout = '';
      let stderr = '';
      let settled = false;
      let timedOut = false;
      let killTimer: ReturnType<typeof setTimeout> | undefined;

      const finish = (result: CommandRunResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutTimer);
        if (killTimer !== undefined) clearTimeout(killTimer);
        untrackChildProcess(child);
        resolvePromise(result);
      };

      const finishTimeout = () => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        const msg = `command timed out after ${timeoutMs}ms`;
        finish({ stdout, stderr: stderr ? `${stderr}\n${msg}` : msg, code: 124 });
      };

      const timeoutTimer = setTimeout(() => {
        timedOut = true;
        signalChild(child, 'SIGTERM', detached);
        killTimer = setTimeout(() => {
          signalChild(child, 'SIGKILL', detached);
          finishTimeout();
        }, Math.min(2_000, Math.max(100, timeoutMs)));
      }, timeoutMs);

      child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
      child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
      child.on('error', (err) => finish({ stdout, stderr: String(err), code: 1 }));
      child.on('exit', () => {
        if (timedOut) finishTimeout();
      });
      child.on('close', (code, signal) => {
        if (timedOut) {
          finishTimeout();
          return;
        }
        finish({ stdout, stderr, code: exitCodeFromClose(code, signal) });
      });
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    });
}
