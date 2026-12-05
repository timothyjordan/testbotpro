import { describe, expect, it } from 'vitest';
import {
  buildSkillsArgs,
  formatWindowsCommand,
  normalizeSkillAction,
  resolveSkillInvocation,
  runInstallShim,
  runSkillShim,
  SKILLS_PKG,
  type CommandRunner,
} from '../src/skill/shim.js';

describe('normalizeSkillAction', () => {
  it('defaults undefined to install and accepts all supported actions', () => {
    expect(normalizeSkillAction(undefined)).toBe('install');
    for (const action of ['install', 'add', 'remove', 'uninstall', 'check', 'update', 'list']) {
      expect(normalizeSkillAction(action)).toBe(action);
    }
  });

  it('throws a clear error on an unknown action', () => {
    expect(() => normalizeSkillAction('bogus')).toThrow(/unknown action "bogus"/i);
  });
});

describe('resolveSkillInvocation', () => {
  it('detects a valid action placed after forwarded flags', () => {
    expect(resolveSkillInvocation('--all', ['remove'])).toEqual({
      action: 'remove',
      extraArgs: ['--all'],
    });
    expect(resolveSkillInvocation('--copy', [])).toEqual({
      action: 'install',
      extraArgs: ['--copy'],
    });
  });

  it('maps legacy --check and --dry-run flags to check (never install)', () => {
    const check = resolveSkillInvocation('--check', []);
    expect(check).toEqual({ action: 'check', extraArgs: [] });
    expect(buildSkillsArgs(check.action, { extraArgs: check.extraArgs })).toEqual([
      '-y',
      SKILLS_PKG,
      'check',
    ]);

    expect(resolveSkillInvocation('--dry-run', ['--json'])).toEqual({
      action: 'check',
      extraArgs: ['--json'],
    });
  });

  it('throws on a mistyped action placed after forwarded flags', () => {
    expect(() => resolveSkillInvocation('--all', ['remvoe'])).toThrow(/unknown action "remvoe"/i);
  });

  it('names removed legacy flags instead of misreading their value as an action', () => {
    expect(() => resolveSkillInvocation('-o', ['json'])).toThrow(/flag "-o" was removed/i);
    expect(() => resolveSkillInvocation('--target', ['/tmp/x'])).toThrow(
      /flag "--target" was removed/i,
    );
  });

  it('rejects --dry-run and --check when combined with an explicit mutating action', () => {
    expect(() => resolveSkillInvocation('uninstall', ['--dry-run'])).toThrow(
      /testbotpro skill check/i,
    );
    expect(() => resolveSkillInvocation('install', ['--check'])).toThrow(/testbotpro skill check/i);
    expect(() => resolveSkillInvocation('--dry-run', ['uninstall'])).toThrow(
      /testbotpro skill check/i,
    );
  });
});

describe('formatWindowsCommand', () => {
  it('quotes arguments containing spaces, cmd metacharacters, or percent signs', () => {
    expect(formatWindowsCommand('npx', ['-y', SKILLS_PKG, 'add', 'my skill & more'])).toBe(
      `npx -y ${SKILLS_PKG} add "my skill & more"`,
    );
    expect(formatWindowsCommand('npx', ['-y', '50%'])).toBe('npx -y "50"^%""');
    expect(formatWindowsCommand('npx', ['-y', '%PATH%'])).not.toContain('%%');
  });
});

describe('buildSkillsArgs', () => {
  it('builds npx skills add args with pinned package and --skill testbotpro for install and add', () => {
    expect(buildSkillsArgs('install', {})).toEqual([
      '-y',
      SKILLS_PKG,
      'add',
      'timothyjordan/testbotpro',
      '--skill',
      'testbotpro',
    ]);
    expect(
      buildSkillsArgs('add', {
        global: true,
        agent: ['claude-code', 'antigravity'],
        yes: true,
        extraArgs: ['--copy'],
      }),
    ).toEqual([
      '-y',
      SKILLS_PKG,
      'add',
      'timothyjordan/testbotpro',
      '--skill',
      'testbotpro',
      '-g',
      '-a',
      'claude-code',
      '-a',
      'antigravity',
      '-y',
      '--copy',
    ]);
  });

  it('builds npx skills remove args for remove and uninstall', () => {
    expect(buildSkillsArgs('uninstall', { global: true, agent: ['cursor'], yes: true })).toEqual([
      '-y',
      SKILLS_PKG,
      'remove',
      'testbotpro',
      '-g',
      '-a',
      'cursor',
      '-y',
    ]);
    expect(buildSkillsArgs('remove', {})).toEqual(['-y', SKILLS_PKG, 'remove', 'testbotpro']);
  });

  it('builds check and update args forwarding shared flags without injecting repo or --skill', () => {
    expect(buildSkillsArgs('check', { global: true, extraArgs: ['--json'] })).toEqual([
      '-y',
      SKILLS_PKG,
      'check',
      '-g',
      '--json',
    ]);
    expect(buildSkillsArgs('update', { global: true, yes: true })).toEqual([
      '-y',
      SKILLS_PKG,
      'update',
      '-g',
      '-y',
    ]);
  });

  it('builds list args with optional -g and -a flags', () => {
    expect(buildSkillsArgs('list', { global: true, agent: ['codex'] })).toEqual([
      '-y',
      SKILLS_PKG,
      'list',
      '-g',
      '-a',
      'codex',
    ]);
  });
});

describe('runInstallShim', () => {
  it('runs only npx skills add when global is false (skips npm install -g)', async () => {
    const calls: { cmd: string; args: string[] }[] = [];
    const run: CommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      return 0;
    };
    const code = await runInstallShim({ yes: true }, { run, log: () => {} });
    expect(code).toBe(0);
    expect(calls).toEqual([
      {
        cmd: 'npx',
        args: ['-y', SKILLS_PKG, 'add', 'timothyjordan/testbotpro', '--skill', 'testbotpro', '-y'],
      },
    ]);
  });

  it('runs npm install -g testbotpro then npx skills add -g when global is true', async () => {
    const calls: { cmd: string; args: string[] }[] = [];
    const run: CommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      return 0;
    };
    const code = await runInstallShim({ global: true }, { run, log: () => {} });
    expect(code).toBe(0);
    expect(calls).toEqual([
      { cmd: 'npm', args: ['install', '-g', 'testbotpro'] },
      {
        cmd: 'npx',
        args: ['-y', SKILLS_PKG, 'add', 'timothyjordan/testbotpro', '--skill', 'testbotpro', '-g'],
      },
    ]);
  });

  it('aborts and does not call npx skills when npm install -g fails', async () => {
    const calls: { cmd: string; args: string[] }[] = [];
    const run: CommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      return cmd === 'npm' ? 1 : 0;
    };
    const code = await runInstallShim({ global: true }, { run, log: () => {} });
    expect(code).toBe(1);
    expect(calls).toEqual([{ cmd: 'npm', args: ['install', '-g', 'testbotpro'] }]);
  });

  it('rejects --dry-run, --check, and removed legacy flags without calling npm or npx', async () => {
    const calls: { cmd: string; args: string[] }[] = [];
    const run: CommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      return 0;
    };
    await expect(
      runInstallShim({ global: true, extraArgs: ['--dry-run'] }, { run, log: () => {} }),
    ).rejects.toThrow(/testbotpro skill check/i);
    await expect(
      runInstallShim({ extraArgs: ['--check'] }, { run, log: () => {} }),
    ).rejects.toThrow(/testbotpro skill check/i);
    await expect(
      runInstallShim({ extraArgs: ['--target', '/tmp/x'] }, { run, log: () => {} }),
    ).rejects.toThrow(/flag "--target" was removed/i);
    expect(calls).toEqual([]);
  });
});

describe('runSkillShim', () => {
  it('delegates directly to npx skills without calling npm even when global is true', async () => {
    const calls: { cmd: string; args: string[] }[] = [];
    const run: CommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      return 0;
    };
    const code = await runSkillShim('install', { global: true, agent: ['antigravity'] }, { run });
    expect(code).toBe(0);
    expect(calls).toEqual([
      {
        cmd: 'npx',
        args: [
          '-y',
          SKILLS_PKG,
          'add',
          'timothyjordan/testbotpro',
          '--skill',
          'testbotpro',
          '-g',
          '-a',
          'antigravity',
        ],
      },
    ]);
  });
});
