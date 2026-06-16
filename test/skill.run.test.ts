import { describe, expect, it } from 'vitest';
import { runSkill, type SkillRunDeps, type SkillRunOptions } from '../src/skill/run.js';
import type { Picker } from '../src/skill/prompt.js';
import type { AgentEntry } from '../src/skill/registry.js';
import type { SkillMode } from '../src/skill/plan.js';
import type { PathCtx } from '../src/skill/registry.js';
import { FakeFs } from './skill.fakeFs.js';

const ctx: PathCtx = { home: '/home/u', cwd: '/proj', env: {} };
const SRC = '---\nname: testbotpro\nmetadata:\n  version: "0.2.0"\n---\nbody\n';
const FOREIGN = '---\nname: other\n---\nx\n';

const CLAUDE_FILE = '/home/u/.claude/skills/testbotpro/SKILL.md';
const CLAUDE_DIR = '/home/u/.claude/skills/testbotpro';
const SHARED_DIR = '/home/u/.agents/skills/testbotpro';
const SHARED_FILE = '/home/u/.agents/skills/testbotpro/SKILL.md';

/** A scripted picker; throws if a method is called that the test did not arrange. */
function picker(over: Partial<Picker> = {}): Picker {
  return {
    selectAgents: over.selectAgents ?? (() => Promise.reject(new Error('selectAgents not scripted'))),
    selectMode: over.selectMode ?? (() => Promise.reject(new Error('selectMode not scripted'))),
    confirm: over.confirm ?? (() => Promise.resolve(true)),
  };
}

function deps(fs: FakeFs, over: Partial<SkillRunDeps> = {}): SkillRunDeps & { logs: string[] } {
  const logs: string[] = [];
  return {
    ctx,
    fs,
    picker: picker(),
    source: { text: SRC, path: '/pkg/SKILL.md', version: '0.2.0' },
    log: (m) => logs.push(m),
    interactive: false,
    logs,
    ...over,
  };
}

function run(fs: FakeFs, opts: SkillRunOptions, d: SkillRunDeps) {
  return runSkill(opts, d);
}

describe('runSkill - install (copy)', () => {
  it('writes the skill for an explicit agent and is idempotent', async () => {
    const fs = new FakeFs();
    const d = deps(fs);
    const r1 = await run(fs, { agent: ['claude'] }, d);
    expect(r1.exitCode).toBe(0);
    expect(fs.readText(CLAUDE_FILE)).toBe(SRC);
    expect(r1.applied).toHaveLength(1);

    const r2 = await run(fs, { agent: ['claude'] }, deps(fs));
    expect(r2.applied).toHaveLength(0);
    expect(r2.plan[0]!.status).toBe('up-to-date');
  });

  it('installs into the project (local scope) under cwd', async () => {
    const fs = new FakeFs();
    await run(fs, { agent: ['claude'], project: true }, deps(fs));
    expect(fs.readText('/proj/.claude/skills/testbotpro/SKILL.md')).toBe(SRC);
  });

  it('blocks a foreign file without --force, overwrites with it', async () => {
    const fs = new FakeFs().seedFile(CLAUDE_FILE, FOREIGN);
    const blocked = await run(fs, { agent: ['claude'] }, deps(fs));
    expect(blocked.applied).toHaveLength(0);
    expect(fs.readText(CLAUDE_FILE)).toBe(FOREIGN);

    const forced = await run(fs, { agent: ['claude'], force: true }, deps(fs));
    expect(forced.applied).toHaveLength(1);
    expect(fs.readText(CLAUDE_FILE)).toBe(SRC);
  });

  it('writes to an explicit --target dir', async () => {
    const fs = new FakeFs();
    await run(fs, { target: '/somewhere/skills' }, deps(fs));
    expect(fs.readText('/somewhere/skills/testbotpro/SKILL.md')).toBe(SRC);
  });
});

describe('runSkill - install (link)', () => {
  it('writes one shared copy and symlinks each agent, idempotently', async () => {
    const fs = new FakeFs();
    const r = await run(fs, { agent: ['claude'], link: true }, deps(fs));
    expect(r.exitCode).toBe(0);
    expect(fs.readText(SHARED_FILE)).toBe(SRC);
    expect(fs.readlink(CLAUDE_DIR)).toBe(SHARED_DIR);
    // reading through the symlink resolves to the shared copy
    expect(fs.readText(CLAUDE_FILE)).toBe(SRC);

    const r2 = await run(fs, { agent: ['claude'], link: true }, deps(fs));
    expect(r2.applied).toHaveLength(0);
  });
});

describe('runSkill - interactive picker', () => {
  it('uses the picked agents and mode, then confirms', async () => {
    const fs = new FakeFs();
    const claudeOnly = (_d: AgentEntry[], all: AgentEntry[]) =>
      Promise.resolve(all.filter((a) => a.name === 'claude'));
    const d = deps(fs, {
      interactive: true,
      picker: picker({
        selectAgents: claudeOnly,
        selectMode: () => Promise.resolve('copy' as SkillMode),
        confirm: () => Promise.resolve(true),
      }),
    });
    const r = await run(fs, {}, d);
    expect(r.applied).toHaveLength(1);
    expect(fs.readText(CLAUDE_FILE)).toBe(SRC);
  });

  it('cancels cleanly when the user declines confirmation', async () => {
    const fs = new FakeFs();
    const d = deps(fs, {
      interactive: true,
      picker: picker({
        selectAgents: (_x, all) => Promise.resolve(all.filter((a) => a.name === 'claude')),
        selectMode: () => Promise.resolve('copy' as SkillMode),
        confirm: () => Promise.resolve(false),
      }),
    });
    const r = await run(fs, {}, d);
    expect(r.cancelled).toBe(true);
    expect(fs.readText(CLAUDE_FILE)).toBeNull();
  });
});

describe('runSkill - check & uninstall', () => {
  it('--check exits 1 on drift and 0 when up to date', async () => {
    const fs = new FakeFs();
    const drift = await run(fs, { agent: ['claude'], check: true }, deps(fs));
    expect(drift.exitCode).toBe(1);
    expect(fs.readText(CLAUDE_FILE)).toBeNull(); // check never writes

    fs.seedFile(CLAUDE_FILE, SRC);
    const clean = await run(fs, { agent: ['claude'], check: true }, deps(fs));
    expect(clean.exitCode).toBe(0);
  });

  it('uninstall removes ours and leaves a foreign install', async () => {
    const fs = new FakeFs()
      .seedFile(CLAUDE_FILE, SRC)
      .seedFile('/home/u/.cursor/skills/testbotpro/SKILL.md', FOREIGN);
    const r = await run(fs, { action: 'uninstall' }, deps(fs));
    expect(r.applied.length).toBeGreaterThan(0);
    expect(fs.exists(CLAUDE_FILE)).toBe(false);
    expect(fs.readText('/home/u/.cursor/skills/testbotpro/SKILL.md')).toBe(FOREIGN);
  });

  it('emits JSON with -o json and does not print text lines', async () => {
    const fs = new FakeFs();
    const d = deps(fs);
    await run(fs, { agent: ['claude'], output: 'json' }, d);
    expect(d.logs).toHaveLength(1);
    const parsed = JSON.parse(d.logs[0]!) as { mode: string; plan: unknown[] };
    expect(parsed.mode).toBe('copy');
    expect(Array.isArray(parsed.plan)).toBe(true);
  });
});
