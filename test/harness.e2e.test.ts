import { execFile } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SKILLS_PKG } from '../src/skill/shim.js';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cliEntry = resolve(repoRoot, 'src/cli.ts');
const tsxImport = pathToFileURL(require.resolve('tsx')).href;

interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

interface RecordedCall {
  cmd: string;
  args: string[];
}

/** Run the real CLI in a child process with an isolated HOME and clean harness env. */
async function runCli(
  args: string[],
  opts: { home: string; cwd: string; env?: Record<string, string | undefined> },
): Promise<CliResult> {
  const cleanEnv: Record<string, string | undefined> = {
    ...process.env,
    HOME: opts.home,
    USERPROFILE: opts.home,
    // Strip host harness overrides so tests behave identically on desktop, CI, and Antigravity VMs.
    ANTIGRAVITY_APP_DATA_DIR: undefined,
    CLAUDE_CONFIG_DIR: undefined,
    CODEX_HOME: undefined,
    XDG_CONFIG_HOME: undefined,
    TESTBOTPRO_HARNESS: undefined,
    TESTBOTPRO_SKILL_SOURCE: undefined,
    ...opts.env,
  };
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(cleanEnv)) {
    if (v !== undefined) env[k] = v;
  }

  try {
    const { stdout, stderr } = await execFileAsync(
      process.execPath,
      ['--import', tsxImport, cliEntry, ...args],
      { cwd: opts.cwd, env, timeout: 30_000 },
    );
    return { code: 0, stdout, stderr };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    return {
      code: typeof e.code === 'number' ? e.code : 1,
      stdout: e.stdout ?? '',
      stderr: e.stderr ?? '',
    };
  }
}

/** Create stubbed `npm`, `npx`, and optional `testbotpro` executables in a temp bin dir that log calls offline. */
function makeStubBin(
  baseDir: string,
  opts: { includeTestbotpro?: boolean } = {},
): { binDir: string; logFile: string; readCalls: () => RecordedCall[] } {
  const binDir = join(baseDir, 'bin');
  const logFile = join(baseDir, 'calls.jsonl');
  mkdirSync(binDir, { recursive: true });
  writeFileSync(logFile, '');

  const bins = opts.includeTestbotpro ? ['npm', 'npx', 'testbotpro'] : ['npm', 'npx'];
  for (const name of bins) {
    const stubPath = join(binDir, name);
    const script = `#!${process.execPath}
const fs = require('node:fs');
fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ cmd: ${JSON.stringify(name)}, args: process.argv.slice(2) }) + '\\n');
`;
    writeFileSync(stubPath, script, 'utf8');
    chmodSync(stubPath, 0o755);
  }

  return {
    binDir,
    logFile,
    readCalls: () =>
      readFileSync(logFile, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as RecordedCall),
  };
}

let tmpRoot: string;

beforeAll(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), 'tbp-harness-e2e-'));
});

afterAll(() => {
  rmSync(tmpRoot, { recursive: true, force: true });
});

describe('CLI E2E: capabilities across the 4 runtime harnesses', () => {
  it('lists all 4 runtime harnesses plus unknown when called without --harness', async () => {
    const home = join(tmpRoot, 'cap-all');
    mkdirSync(home, { recursive: true });
    const res = await runCli(['capabilities'], { home, cwd: home });
    expect(res.code).toBe(0);
    const parsed = JSON.parse(res.stdout) as Record<string, unknown>;
    expect(Object.keys(parsed)).toEqual(
      expect.arrayContaining(['claude-code', 'antigravity', 'codex', 'cursor', 'unknown']),
    );
  }, 30_000);

  it.each([
    { harness: 'claude-code', cleanSubagent: true, fileDeny: true, confidenceCap: 1 },
    { harness: 'antigravity', cleanSubagent: true, fileDeny: false, confidenceCap: 1 },
    { harness: 'codex', cleanSubagent: false, fileDeny: false, confidenceCap: 0.7 },
    { harness: 'cursor', cleanSubagent: false, fileDeny: false, confidenceCap: 0.7 },
    { harness: 'unrecognized-agent', cleanSubagent: false, fileDeny: false, confidenceCap: 0.6 },
  ])(
    'reports expected capabilities for --harness $harness',
    async ({ harness, cleanSubagent, fileDeny, confidenceCap }) => {
      const home = join(tmpRoot, `cap-${harness}`);
      mkdirSync(home, { recursive: true });
      const res = await runCli(['capabilities', '--harness', harness], { home, cwd: home });
      expect(res.code).toBe(0);
      const parsed = JSON.parse(res.stdout) as {
        cleanSubagent: boolean;
        fileDeny: boolean;
        confidenceCap: number;
      };
      expect(parsed.cleanSubagent).toBe(cleanSubagent);
      expect(parsed.fileDeny).toBe(fileDeny);
      expect(parsed.confidenceCap).toBe(confidenceCap);
    },
    30_000,
  );
});

describe('CLI E2E: install and skill npx-skills shim (offline stubbed PATH)', () => {
  it('testbotpro install runs npx -y skills add without npm install -g', async () => {
    const dir = join(tmpRoot, 'shim-install-local');
    const stub = makeStubBin(dir);
    const res = await runCli(['install'], {
      home: dir,
      cwd: dir,
      env: { PATH: `${stub.binDir}:${process.env.PATH ?? ''}` },
    });
    expect(res.code, res.stderr).toBe(0);
    expect(res.stdout).toContain('/testbotpro init');
    expect(stub.readCalls()).toEqual([
      {
        cmd: 'npx',
        args: ['-y', SKILLS_PKG, 'add', 'timothyjordan/testbotpro', '--skill', 'testbotpro'],
      },
    ]);
  }, 30_000);

  it.each([
    { label: 'testbotpro -g install', cliArgs: ['-g', 'install'] },
    { label: 'testbotpro install -g', cliArgs: ['install', '-g'] },
  ])(
    '$label runs npm install -g testbotpro then hands off to testbotpro skill install -g when on PATH',
    async ({ label, cliArgs }) => {
      const slug = label.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
      const dir = join(tmpRoot, `shim-${slug}`);
      const stub = makeStubBin(dir, { includeTestbotpro: true });
      const res = await runCli(cliArgs, {
        home: dir,
        cwd: dir,
        env: { PATH: stub.binDir },
      });
      expect(res.code, res.stderr).toBe(0);
      expect(res.stdout).not.toContain('/testbotpro init');
      expect(stub.readCalls()).toEqual([
        { cmd: 'npm', args: ['install', '-g', 'testbotpro'] },
        { cmd: 'testbotpro', args: ['skill', 'install', '-g'] },
      ]);
    },
    30_000,
  );

  it(
    'testbotpro install -g falls back to npx -y skills add -g when testbotpro is not on PATH',
    async () => {
      const dir = join(tmpRoot, 'shim-install-g-fallback');
      const stub = makeStubBin(dir, { includeTestbotpro: false });
      const res = await runCli(['install', '-g'], {
        home: dir,
        cwd: dir,
        env: { PATH: stub.binDir },
      });
      expect(res.code, res.stderr).toBe(0);
      expect(res.stdout).toContain('/testbotpro init');
      expect(stub.readCalls()).toEqual([
        { cmd: 'npm', args: ['install', '-g', 'testbotpro'] },
        {
          cmd: 'npx',
          args: ['-y', SKILLS_PKG, 'add', 'timothyjordan/testbotpro', '--skill', 'testbotpro', '-g'],
        },
      ]);
    },
    30_000,
  );

  it.each(['claude-code', 'antigravity', 'codex', 'cursor'])(
    'testbotpro skill -a %s -y forwards agent and yes flags to npx skills add',
    async (harness) => {
      const dir = join(tmpRoot, `shim-skill-${harness}`);
      const stub = makeStubBin(dir);
      const res = await runCli(['skill', '-a', harness, '-y'], {
        home: dir,
        cwd: dir,
        env: { PATH: `${stub.binDir}:${process.env.PATH ?? ''}` },
      });
      expect(res.code, res.stderr).toBe(0);
      expect(res.stdout).toContain('/testbotpro init');
      expect(stub.readCalls()).toEqual([
        {
          cmd: 'npx',
          args: [
            '-y',
            SKILLS_PKG,
            'add',
            'timothyjordan/testbotpro',
            '--skill',
            'testbotpro',
            '-a',
            harness,
            '-y',
          ],
        },
      ]);
    },
    30_000,
  );

  it('testbotpro skill remove and check delegate to npx skills remove and check', async () => {
    const dir = join(tmpRoot, 'shim-remove-check');
    const stub = makeStubBin(dir);
    const env = { PATH: `${stub.binDir}:${process.env.PATH ?? ''}` };

    const rem = await runCli(['skill', 'remove', '-g', '-y'], { home: dir, cwd: dir, env });
    expect(rem.code, rem.stderr).toBe(0);
    expect(rem.stdout).not.toContain('/testbotpro init');

    const chk = await runCli(['skill', 'check'], { home: dir, cwd: dir, env });
    expect(chk.code, chk.stderr).toBe(0);
    expect(chk.stdout).not.toContain('/testbotpro init');

    const legacyChk = await runCli(['skill', '--check'], { home: dir, cwd: dir, env });
    expect(legacyChk.code, legacyChk.stderr).toBe(0);
    expect(legacyChk.stdout).not.toContain('/testbotpro init');

    expect(stub.readCalls()).toEqual([
      { cmd: 'npx', args: ['-y', SKILLS_PKG, 'remove', 'testbotpro', '-g', '-y'] },
      { cmd: 'npx', args: ['-y', SKILLS_PKG, 'check'] },
      { cmd: 'npx', args: ['-y', SKILLS_PKG, 'check'] },
    ]);
  }, 30_000);

  it('forwards unknown flags when skill action is omitted and rejects unknown actions', async () => {
    const dir = join(tmpRoot, 'shim-extra-flags');
    const stub = makeStubBin(dir);
    const env = { PATH: `${stub.binDir}:${process.env.PATH ?? ''}` };

    const skillCopy = await runCli(['skill', '--copy'], { home: dir, cwd: dir, env });
    expect(skillCopy.code, skillCopy.stderr).toBe(0);

    const skillFlagBeforeAction = await runCli(['skill', '--all', 'remove'], { home: dir, cwd: dir, env });
    expect(skillFlagBeforeAction.code, skillFlagBeforeAction.stderr).toBe(0);

    const installCopy = await runCli(['install', '--copy'], { home: dir, cwd: dir, env });
    expect(installCopy.code, installCopy.stderr).toBe(0);

    const bogus = await runCli(['skill', 'bogus'], { home: dir, cwd: dir, env });
    expect(bogus.code).not.toBe(0);
    expect(bogus.stderr).toMatch(/unknown action "bogus"/i);

    const installDryRun = await runCli(['install', '--dry-run'], { home: dir, cwd: dir, env });
    expect(installDryRun.code).not.toBe(0);
    expect(installDryRun.stderr).toMatch(/testbotpro skill check/i);

    expect(stub.readCalls()).toEqual([
      {
        cmd: 'npx',
        args: ['-y', SKILLS_PKG, 'add', 'timothyjordan/testbotpro', '--skill', 'testbotpro', '--copy'],
      },
      {
        cmd: 'npx',
        args: ['-y', SKILLS_PKG, 'remove', 'testbotpro', '--all'],
      },
      {
        cmd: 'npx',
        args: ['-y', SKILLS_PKG, 'add', 'timothyjordan/testbotpro', '--skill', 'testbotpro', '--copy'],
      },
    ]);
  }, 30_000);

  it('suppresses the post-install prompt when --json is forwarded to testbotpro install', async () => {
    const dir = join(tmpRoot, 'shim-install-json');
    const stub = makeStubBin(dir);
    const res = await runCli(['install', '--json'], {
      home: dir,
      cwd: dir,
      env: { PATH: `${stub.binDir}:${process.env.PATH ?? ''}` },
    });
    expect(res.code, res.stderr).toBe(0);
    expect(res.stdout).not.toContain('/testbotpro init');
    expect(stub.readCalls()).toEqual([
      {
        cmd: 'npx',
        args: ['-y', SKILLS_PKG, 'add', 'timothyjordan/testbotpro', '--skill', 'testbotpro', '--json'],
      },
    ]);
  }, 30_000);
});
