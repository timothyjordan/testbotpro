import { describe, expect, it } from 'vitest';
import {
  AGENT_REGISTRY,
  agentByName,
  DEFAULT_AGENT,
  localSkillsDir,
  sharedSkillsDir,
  SKILL_NAME,
  type PathCtx,
} from '../src/skill/registry.js';

const ctx: PathCtx = { home: '/home/u', cwd: '/proj', env: {} };

describe('AGENT_REGISTRY', () => {
  it('offers every supported harness (pinned count)', () => {
    // This count is intentionally pinned: adding an agent updates it here, which
    // is the signal that detection/picker/uninstall all flow through the registry.
    expect(AGENT_REGISTRY).toHaveLength(11);
    expect(AGENT_REGISTRY.map((a) => a.name)).toEqual([
      'claude',
      'cursor',
      'copilot',
      'gemini',
      'codex',
      'windsurf',
      'antigravity',
      'cline',
      'opencode',
      'roo',
      'zed',
    ]);
  });

  it('has a unique, stable name and a label for each agent', () => {
    const names = AGENT_REGISTRY.map((a) => a.name);
    expect(new Set(names).size).toBe(names.length);
    for (const a of AGENT_REGISTRY) expect(a.label.length).toBeGreaterThan(0);
  });

  it('resolves Claude Code global + local skills dirs', () => {
    const claude = agentByName('claude')!;
    expect(claude.globalSkillsDir(ctx)).toBe('/home/u/.claude/skills');
    expect(localSkillsDir(claude, ctx)).toBe('/proj/.claude/skills');
  });

  it('resolves Antigravity global skills dir to ~/.gemini/config/skills and local to .agents/skills', () => {
    const antigravity = agentByName('antigravity')!;
    expect(antigravity.globalSkillsDir(ctx)).toBe('/home/u/.gemini/config/skills');
    expect(localSkillsDir(antigravity, ctx)).toBe('/proj/.agents/skills');
    expect(antigravity.detectDirs(ctx)).toEqual([
      '/home/u/.gemini/antigravity',
      '/home/u/.gemini/config',
    ]);
  });

  it('honors CLAUDE_CONFIG_DIR and XDG_CONFIG_HOME overrides', () => {
    const claude = agentByName('claude')!;
    const opencode = agentByName('opencode')!;
    expect(claude.globalSkillsDir({ ...ctx, env: { CLAUDE_CONFIG_DIR: '/cfg/claude' } })).toBe(
      '/cfg/claude/skills',
    );
    expect(opencode.globalSkillsDir({ ...ctx, env: { XDG_CONFIG_HOME: '/xdg' } })).toBe(
      '/xdg/opencode/skills',
    );
  });

  it('maps the cross-agent harnesses onto the shared .agents/skills dir', () => {
    expect(agentByName('codex')!.localDir).toBe('.agents/skills');
    expect(agentByName('cline')!.globalSkillsDir(ctx)).toBe(sharedSkillsDir(ctx, 'global'));
  });

  it('DEFAULT_AGENT and SKILL_NAME are wired', () => {
    expect(agentByName(DEFAULT_AGENT)).toBeDefined();
    expect(SKILL_NAME).toBe('testbotpro');
  });
});
