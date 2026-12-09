import { describe, expect, it } from 'vitest';
import { renderCliContract, type CLITargetSpec } from '../src/e2e/cliContract.js';
import {
  CLI_HANDLE_SIGNATURE,
  CLI_SPECIFIER,
  renderCliHelper,
  resolveBin,
} from '../src/e2e/cliHelper.js';

const TARGET: CLITargetSpec = {
  bin: ['node', 'dist/cli.js'],
  appDir: '/abs/pkg',
  contract: {
    summary: 'Formats a byte count into a human-readable string.',
    usage: ['--input <n>: bytes to format', 'exit 1 on invalid input'],
  },
};

describe('renderCliContract (the CLI façade)', () => {
  const text = renderCliContract(TARGET);

  it('describes how to drive the CLI and what it does', () => {
    expect(text).toMatch(/@cli/);
    expect(text).toMatch(/cli\.run\(args\)/);
    expect(text).toMatch(/Formats a byte count/);
  });

  it('lists documented usage when present', () => {
    expect(text).toMatch(/--input <n>: bytes to format/);
    expect(text).toMatch(/exit 1 on invalid input/);
  });
});

describe('resolveBin', () => {
  it('resolves a path-like script entry against appDir, leaves bare commands', () => {
    expect(resolveBin(['node', 'dist/cli.js'], '/abs/pkg')).toEqual([
      'node',
      '/abs/pkg/dist/cli.js',
    ]);
  });

  it('leaves an already-absolute path untouched', () => {
    expect(resolveBin(['node', '/elsewhere/cli.js'], '/abs/pkg')).toEqual([
      'node',
      '/elsewhere/cli.js',
    ]);
  });

  it('resolves non-JS script arguments against appDir while keeping bare bin[0] commands on PATH', () => {
    expect(resolveBin(['python3', 'cli.py'], '/abs/pkg')).toEqual(['python3', '/abs/pkg/cli.py']);
    expect(resolveBin(['python3', 'CLI.PY'], '/abs/pkg')).toEqual(['python3', '/abs/pkg/CLI.PY']);
    expect(resolveBin(['ruby', 'app.rb'], '/abs/pkg')).toEqual(['ruby', '/abs/pkg/app.rb']);
    expect(resolveBin(['java', '-jar', 'app.jar'], '/abs/pkg')).toEqual([
      'java',
      '-jar',
      '/abs/pkg/app.jar',
    ]);
    expect(resolveBin(['deploy.sh'], '/abs/pkg')).toEqual(['deploy.sh']);
    expect(resolveBin(['./deploy.sh'], '/abs/pkg')).toEqual(['/abs/pkg/deploy.sh']);
    expect(resolveBin(['cli.mjs'], '/abs/pkg')).toEqual(['/abs/pkg/cli.mjs']);
  });
});

describe('renderCliHelper (judge-time @cli binding)', () => {
  const helper = renderCliHelper(TARGET);

  it('binds the resolved binary argv', () => {
    expect(helper).toMatch(/const BIN = \["node","\/abs\/pkg\/dist\/cli\.js"\]/);
  });

  it('spawns and captures, exposing only run + tempDir', () => {
    expect(helper).toMatch(/spawn\(BIN\[0\]/);
    expect(helper).toMatch(/export const cli = \{ run, tempDir \}/);
  });

  it('the @cli signature shown at generation time documents the seam', () => {
    expect(CLI_SPECIFIER).toBe('@cli');
    expect(CLI_HANDLE_SIGNATURE).toMatch(/run\(args/);
    expect(CLI_HANDLE_SIGNATURE).toMatch(/tempDir\(\)/);
  });
});
