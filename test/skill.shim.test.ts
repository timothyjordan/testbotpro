import { describe, expect, it } from 'vitest';
import {
  buildGlobalHandoffArgs,
  buildSkillsArgs,
  formatPostInstallPrompt,
  formatWindowsCommand,
  normalizeSkillAction,
  resolveSkillInvocation,
  runInstallShim,
  runSkillShim,
  shouldPrintPostInstallPrompt,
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

describe('buildGlobalHandoffArgs', () => {
  it('always starts with skill install -g and forwards agent, yes, and extraArgs without mutating inputs', () => {
    const agent = ['claude-code', 'antigravity'];
    const extraArgs = ['--copy', '--all'];
    const opts = { global: true, agent, yes: true, extraArgs };
    expect(buildGlobalHandoffArgs(opts)).toEqual([
      'skill',
      'install',
      '-g',
      '-a',
      'claude-code',
      '-a',
      'antigravity',
      '-y',
      '--copy',
      '--all',
    ]);
    expect(agent).toEqual(['claude-code', 'antigravity']);
    expect(extraArgs).toEqual(['--copy', '--all']);
    expect(buildGlobalHandoffArgs({})).toEqual(['skill', 'install', '-g']);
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

  it('runs npm install -g testbotpro then hands off to testbotpro skill install -g when global is true', async () => {
    const calls: { cmd: string; args: string[] }[] = [];
    const logs: string[] = [];
    const run: CommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      return 0;
    };
    const code = await runInstallShim(
      { global: true, agent: ['claude-code'], yes: true, extraArgs: ['--copy'] },
      { run, log: (m) => logs.push(m) },
    );
    expect(code).toBe(0);
    expect(calls).toEqual([
      { cmd: 'npm', args: ['install', '-g', 'testbotpro'] },
      {
        cmd: 'testbotpro',
        args: ['skill', 'install', '-g', '-a', 'claude-code', '-y', '--copy'],
      },
    ]);
    expect(logs.join('\n')).not.toContain('/testbotpro init');
  });

  it('aborts and does not call testbotpro or npx when npm install -g fails', async () => {
    const calls: { cmd: string; args: string[] }[] = [];
    const run: CommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      return cmd === 'npm' ? 1 : 0;
    };
    const code = await runInstallShim({ global: true }, { run, log: () => {} });
    expect(code).toBe(1);
    expect(calls).toEqual([{ cmd: 'npm', args: ['install', '-g', 'testbotpro'] }]);
  });

  it('returns non-zero exit code from testbotpro handoff without falling back to npx', async () => {
    const calls: { cmd: string; args: string[] }[] = [];
    const logs: string[] = [];
    const run: CommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      return cmd === 'testbotpro' ? 2 : 0;
    };
    const code = await runInstallShim(
      { global: true },
      { run, log: (m) => logs.push(m), platform: 'linux' },
    );
    expect(code).toBe(2);
    expect(calls).toEqual([
      { cmd: 'npm', args: ['install', '-g', 'testbotpro'] },
      { cmd: 'testbotpro', args: ['skill', 'install', '-g'] },
    ]);
    expect(logs.join('\n')).not.toContain('/testbotpro init');
  });

  it('falls back to npx skills add -g when testbotpro is missing on PATH (ENOENT)', async () => {
    const calls: { cmd: string; args: string[] }[] = [];
    const logs: string[] = [];
    const run: CommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      if (cmd === 'testbotpro') {
        const err = new Error('spawn testbotpro ENOENT') as NodeJS.ErrnoException;
        err.code = 'ENOENT';
        throw err;
      }
      return 0;
    };
    const code = await runInstallShim(
      { global: true, yes: true },
      { run, log: (m) => logs.push(m), platform: 'linux' },
    );
    expect(code).toBe(0);
    expect(calls).toEqual([
      { cmd: 'npm', args: ['install', '-g', 'testbotpro'] },
      { cmd: 'testbotpro', args: ['skill', 'install', '-g', '-y'] },
      {
        cmd: 'npx',
        args: ['-y', SKILLS_PKG, 'add', 'timothyjordan/testbotpro', '--skill', 'testbotpro', '-g', '-y'],
      },
    ]);
    expect(logs.join('\n')).toContain('/testbotpro init');
  });

  it('falls back to npx on exit code 9009 on win32, but propagates 9009 on non-win32', async () => {
    const winCalls: { cmd: string; args: string[] }[] = [];
    const winLogs: string[] = [];
    const run9009: (target: { cmd: string; args: string[] }[]) => CommandRunner =
      (target) => async (cmd, args) => {
        target.push({ cmd, args });
        return cmd === 'testbotpro' ? 9009 : 0;
      };

    expect(
      await runInstallShim(
        { global: true },
        { run: run9009(winCalls), log: (m) => winLogs.push(m), platform: 'win32' },
      ),
    ).toBe(0);
    expect(winCalls).toEqual([
      { cmd: 'npm', args: ['install', '-g', 'testbotpro'] },
      { cmd: 'testbotpro', args: ['skill', 'install', '-g'] },
      {
        cmd: 'npx',
        args: ['-y', SKILLS_PKG, 'add', 'timothyjordan/testbotpro', '--skill', 'testbotpro', '-g'],
      },
    ]);
    expect(winLogs.join('\n')).toContain('/testbotpro init');

    const linuxCalls: { cmd: string; args: string[] }[] = [];
    expect(
      await runInstallShim(
        { global: true },
        { run: run9009(linuxCalls), log: () => {}, platform: 'linux' },
      ),
    ).toBe(9009);
    expect(linuxCalls).toEqual([
      { cmd: 'npm', args: ['install', '-g', 'testbotpro'] },
      { cmd: 'testbotpro', args: ['skill', 'install', '-g'] },
    ]);
  });

  it('rethrows non-ENOENT errors from testbotpro without falling back to npx', async () => {
    const calls: { cmd: string; args: string[] }[] = [];
    const run: CommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      if (cmd === 'testbotpro') {
        const err = new Error('spawn testbotpro EACCES') as NodeJS.ErrnoException;
        err.code = 'EACCES';
        throw err;
      }
      return 0;
    };
    await expect(runInstallShim({ global: true }, { run, log: () => {} })).rejects.toThrow(/EACCES/);
    expect(calls).toEqual([
      { cmd: 'npm', args: ['install', '-g', 'testbotpro'] },
      { cmd: 'testbotpro', args: ['skill', 'install', '-g'] },
    ]);
  });

  it('rejects --dry-run, --check (including =value forms), and removed legacy flags without calling npm or npx', async () => {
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
      runInstallShim({ global: true, extraArgs: ['--check=true'] }, { run, log: () => {} }),
    ).rejects.toThrow(/testbotpro skill check/i);
    await expect(
      runInstallShim({ extraArgs: ['--dry-run=false'] }, { run, log: () => {} }),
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
    const logs: string[] = [];
    const run: CommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      return 0;
    };
    const code = await runSkillShim(
      'install',
      { global: true, agent: ['antigravity'] },
      { run, log: (m) => logs.push(m) },
    );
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
    expect(logs.join('\n')).toContain('/testbotpro init');
  });

  it('logs the post-install prompt for add on exit 0, and suppresses it for non-install actions, --json, and non-zero exits', async () => {
    const runOk: CommandRunner = async () => 0;
    const runFail: CommandRunner = async () => 1;

    const addLogs: string[] = [];
    expect(await runSkillShim('add', {}, { run: runOk, log: (m) => addLogs.push(m) })).toBe(0);
    expect(addLogs.join('\n')).toContain('/testbotpro init');

    const jsonLogs: string[] = [];
    expect(
      await runSkillShim('add', { extraArgs: ['--json'] }, { run: runOk, log: (m) => jsonLogs.push(m) }),
    ).toBe(0);
    expect(jsonLogs).toEqual([]);

    const failLogs: string[] = [];
    expect(await runSkillShim('install', {}, { run: runFail, log: (m) => failLogs.push(m) })).toBe(1);
    expect(failLogs).toEqual([]);

    for (const action of ['remove', 'uninstall', 'check', 'update', 'list'] as const) {
      const actionLogs: string[] = [];
      expect(await runSkillShim(action, {}, { run: runOk, log: (m) => actionLogs.push(m) })).toBe(0);
      expect(actionLogs).toEqual([]);
    }
  });
});

describe('post-install prompt', () => {
  it('prints only for install/add actions and suppresses when --json is passed', () => {
    expect(shouldPrintPostInstallPrompt('install', {})).toBe(true);
    expect(shouldPrintPostInstallPrompt('add', {})).toBe(true);
    expect(shouldPrintPostInstallPrompt('install', { extraArgs: ['--json'] })).toBe(false);
    expect(shouldPrintPostInstallPrompt('add', { extraArgs: ['--json=true'] })).toBe(false);
    for (const action of ['remove', 'uninstall', 'check', 'update', 'list'] as const) {
      expect(shouldPrintPostInstallPrompt(action, {})).toBe(false);
    }
  });

  it('includes /testbotpro init, chat fallback, AGENTS.md/CLAUDE.md, and optional stop hook', () => {
    const text = formatPostInstallPrompt();
    expect(text).toContain('/testbotpro init');
    expect(text).toContain('run testbotpro init');
    expect(text).toContain('AGENTS.md');
    expect(text).toContain('CLAUDE.md');
    expect(text).toMatch(/stop hook/i);
  });

  it('logs the post-install prompt from runInstallShim only when parent runs npx on exit 0 without --json', async () => {
    const runOk: CommandRunner = async () => 0;
    const runEnoentFallback: CommandRunner = async (cmd) => {
      if (cmd === 'testbotpro') {
        const err = new Error('spawn testbotpro ENOENT') as NodeJS.ErrnoException;
        err.code = 'ENOENT';
        throw err;
      }
      return 0;
    };
    const runNpxFail: CommandRunner = async (cmd) => (cmd === 'npx' ? 2 : 0);
    const runNpmFail: CommandRunner = async (cmd) => (cmd === 'npm' ? 1 : 0);

    const localLogs: string[] = [];
    expect(await runInstallShim({}, { run: runOk, log: (m) => localLogs.push(m) })).toBe(0);
    expect(localLogs.join('\n')).toContain('/testbotpro init');

    const globalHandoffLogs: string[] = [];
    expect(
      await runInstallShim({ global: true }, { run: runOk, log: (m) => globalHandoffLogs.push(m) }),
    ).toBe(0);
    expect(globalHandoffLogs.join('\n')).not.toContain('/testbotpro init');

    const globalFallbackLogs: string[] = [];
    expect(
      await runInstallShim(
        { global: true },
        { run: runEnoentFallback, log: (m) => globalFallbackLogs.push(m) },
      ),
    ).toBe(0);
    expect(globalFallbackLogs.join('\n')).toContain('/testbotpro init');

    const globalFallbackJsonLogs: string[] = [];
    expect(
      await runInstallShim(
        { global: true, extraArgs: ['--json'] },
        { run: runEnoentFallback, log: (m) => globalFallbackJsonLogs.push(m) },
      ),
    ).toBe(0);
    expect(globalFallbackJsonLogs.join('\n')).not.toContain('/testbotpro init');

    const npxFailLogs: string[] = [];
    expect(await runInstallShim({}, { run: runNpxFail, log: (m) => npxFailLogs.push(m) })).toBe(2);
    expect(npxFailLogs.join('\n')).not.toContain('/testbotpro init');

    const npmFailLogs: string[] = [];
    expect(
      await runInstallShim({ global: true }, { run: runNpmFail, log: (m) => npmFailLogs.push(m) }),
    ).toBe(1);
    expect(npmFailLogs.join('\n')).not.toContain('/testbotpro init');

    const jsonLogs: string[] = [];
    expect(
      await runInstallShim({ extraArgs: ['--json'] }, { run: runOk, log: (m) => jsonLogs.push(m) }),
    ).toBe(0);
    expect(jsonLogs.join('\n')).not.toContain('/testbotpro init');
  });
});
