import { describe, expect, it } from 'vitest';
import {
  computeInstallPlan,
  computeUninstallPlan,
  type InstallPlanInput,
} from '../src/skill/plan.js';
import { agentByName, type PathCtx } from '../src/skill/registry.js';
import { FakeFs } from './skill.fakeFs.js';

const ctx: PathCtx = { home: '/home/u', cwd: '/proj', env: {} };
const SRC = '---\nname: testbotpro\nmetadata:\n  version: "0.2.0"\n---\nbody\n';
const FOREIGN = '---\nname: somethingelse\n---\nx\n';

const claude = agentByName('claude')!;
const cline = agentByName('cline')!; // global skills dir IS the shared .agents/skills

function base(over: Partial<InstallPlanInput>): InstallPlanInput {
  return {
    agents: [claude],
    mode: 'copy',
    scope: 'global',
    ctx,
    fs: new FakeFs(),
    sourceText: SRC,
    force: false,
    ...over,
  };
}

const CLAUDE_FILE = '/home/u/.claude/skills/testbotpro/SKILL.md';
const CLAUDE_DIR = '/home/u/.claude/skills/testbotpro';
const SHARED_DIR = '/home/u/.agents/skills/testbotpro';
const SHARED_FILE = '/home/u/.agents/skills/testbotpro/SKILL.md';

describe('computeInstallPlan - copy mode', () => {
  it('creates a copy when nothing is there', () => {
    const [e] = computeInstallPlan(base({ fs: new FakeFs() }));
    expect(e).toMatchObject({ op: 'write', path: CLAUDE_FILE, status: 'create' });
  });

  it('is up-to-date when the copy already matches', () => {
    const fs = new FakeFs().seedFile(CLAUDE_FILE, SRC);
    const [e] = computeInstallPlan(base({ fs }));
    expect(e).toMatchObject({ op: 'noop', status: 'up-to-date' });
  });

  it('updates when our copy drifted', () => {
    const fs = new FakeFs().seedFile(CLAUDE_FILE, SRC.replace('body', 'old'));
    const [e] = computeInstallPlan(base({ fs }));
    expect(e).toMatchObject({ op: 'write', status: 'update' });
  });

  it('blocks a foreign file unless --force', () => {
    const fs = new FakeFs().seedFile(CLAUDE_FILE, FOREIGN);
    expect(computeInstallPlan(base({ fs }))[0]).toMatchObject({ op: 'noop', status: 'blocked' });
    expect(computeInstallPlan(base({ fs, force: true }))[0]).toMatchObject({
      op: 'write',
      status: 'update',
    });
  });

  it('groups agents that share a skills dir into one entry', () => {
    const codex = agentByName('codex')!;
    const antigravity = agentByName('antigravity')!;
    // In local scope, codex + antigravity both map to .agents/skills.
    const plan = computeInstallPlan(base({ agents: [codex, antigravity], scope: 'local' }));
    expect(plan).toHaveLength(1);
    expect(plan[0]!.path).toBe('/proj/.agents/skills/testbotpro/SKILL.md');
  });

  it('deduplicates gemini and antigravity into ~/.gemini/skills on a remote VM', () => {
    const gemini = agentByName('gemini')!;
    const antigravity = agentByName('antigravity')!;
    const vmCtx: PathCtx = { ...ctx, env: { ANTIGRAVITY_APP_DATA_DIR: '/opt/antigravity' } };
    const plan = computeInstallPlan(base({ agents: [gemini, antigravity], ctx: vmCtx }));
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({
      agent: 'gemini+antigravity',
      op: 'write',
      path: '/home/u/.gemini/skills/testbotpro/SKILL.md',
      status: 'create',
    });

    const jetskiFs = new FakeFs().seedDir('/home/u/.gemini/jetski');
    const jetskiPlan = computeInstallPlan(base({ agents: [gemini, antigravity], fs: jetskiFs }));
    expect(jetskiPlan).toHaveLength(1);
    expect(jetskiPlan[0]).toMatchObject({
      agent: 'gemini+antigravity',
      op: 'write',
      path: '/home/u/.gemini/skills/testbotpro/SKILL.md',
      status: 'create',
    });
  });
});

describe('computeInstallPlan - link mode', () => {
  it('writes one shared copy and a symlink per agent', () => {
    const plan = computeInstallPlan(base({ mode: 'link', fs: new FakeFs() }));
    expect(plan.find((e) => e.agent === '(shared)')).toMatchObject({
      op: 'write',
      path: SHARED_FILE,
      status: 'create',
    });
    expect(plan.find((e) => e.agent === 'claude')).toMatchObject({
      op: 'symlink',
      path: CLAUDE_DIR,
      linkTarget: SHARED_DIR,
      status: 'create',
    });
  });

  it('is up-to-date when the shared copy and symlink are already correct', () => {
    const fs = new FakeFs().seedFile(SHARED_FILE, SRC).seedSymlink(CLAUDE_DIR, SHARED_DIR);
    const plan = computeInstallPlan(base({ mode: 'link', fs }));
    expect(plan.every((e) => e.status === 'up-to-date')).toBe(true);
    expect(plan.every((e) => e.op === 'noop')).toBe(true);
  });

  it('treats an agent whose dir IS the shared dir as reading it directly', () => {
    const plan = computeInstallPlan(base({ agents: [cline], mode: 'link', fs: new FakeFs() }));
    const clineEntry = plan.find((e) => e.agent === 'cline');
    expect(clineEntry).toMatchObject({ op: 'noop', status: 'up-to-date' });
    expect(clineEntry!.reason).toMatch(/shared/);
  });

  it('repoints a stale symlink', () => {
    const fs = new FakeFs().seedFile(SHARED_FILE, SRC).seedSymlink(CLAUDE_DIR, '/somewhere/else');
    const claudeEntry = computeInstallPlan(base({ mode: 'link', fs })).find((e) => e.agent === 'claude');
    expect(claudeEntry).toMatchObject({ op: 'symlink', status: 'update' });
  });
});

describe('computeUninstallPlan', () => {
  it('removes only our installs and leaves foreign testbotpro dirs alone', () => {
    const fs = new FakeFs()
      .seedFile(CLAUDE_FILE, SRC) // ours (copy)
      .seedFile('/home/u/.cursor/skills/testbotpro/SKILL.md', FOREIGN); // not ours
    const plan = computeUninstallPlan({ scope: 'global', ctx, fs });
    const paths = plan.map((e) => e.path);
    expect(paths).toContain(CLAUDE_DIR);
    expect(paths).not.toContain('/home/u/.cursor/skills/testbotpro');
    expect(plan.every((e) => e.op === 'remove')).toBe(true);
  });

  it('removes a symlinked install', () => {
    const fs = new FakeFs().seedFile(SHARED_FILE, SRC).seedSymlink(CLAUDE_DIR, SHARED_DIR);
    const plan = computeUninstallPlan({ scope: 'global', ctx, fs });
    expect(plan.map((e) => e.path).sort()).toEqual([SHARED_DIR, CLAUDE_DIR].sort());
  });

  it('removes both VM and desktop installs for antigravity without leaving orphans', () => {
    const antigravity = agentByName('antigravity')!;
    const vmFile = '/home/u/.gemini/skills/testbotpro/SKILL.md';
    const desktopFile = '/home/u/.gemini/antigravity/skills/testbotpro/SKILL.md';

    // With ANTIGRAVITY_APP_DATA_DIR set, uninstall still cleans up an earlier desktop install.
    const envFs = new FakeFs().seedFile(vmFile, SRC).seedFile(desktopFile, SRC);
    const vmCtx: PathCtx = { ...ctx, env: { ANTIGRAVITY_APP_DATA_DIR: '/opt/antigravity' } };
    expect(
      computeUninstallPlan({ scope: 'global', ctx: vmCtx, fs: envFs, agents: [antigravity] })
        .map((e) => e.path)
        .sort(),
    ).toEqual(['/home/u/.gemini/antigravity/skills/testbotpro', '/home/u/.gemini/skills/testbotpro']);

    // Without env var, uninstall still finds a VM install under ~/.gemini/skills.
    const jetskiFs = new FakeFs().seedDir('/home/u/.gemini/jetski').seedFile(vmFile, SRC);
    expect(
      computeUninstallPlan({ scope: 'global', ctx, fs: jetskiFs, agents: [antigravity] }).map(
        (e) => e.path,
      ),
    ).toEqual(['/home/u/.gemini/skills/testbotpro']);

    // On desktop (no ANTIGRAVITY_APP_DATA_DIR, desktop dir exists), targeting antigravity
    // must not remove Gemini CLI's ~/.gemini/skills install.
    const desktopFs = new FakeFs().seedFile(desktopFile, SRC).seedFile(vmFile, SRC);
    expect(
      computeUninstallPlan({ scope: 'global', ctx, fs: desktopFs, agents: [antigravity] }).map(
        (e) => e.path,
      ),
    ).toEqual(['/home/u/.gemini/antigravity/skills/testbotpro']);
  });
});
