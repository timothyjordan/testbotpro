import { join } from 'node:path';
import {
  AGENT_REGISTRY,
  localSkillsDir,
  sharedSkillsDir,
  SKILL_FILENAME,
  SKILL_NAME,
  type AgentEntry,
  type PathCtx,
} from './registry.js';
import { isOurSkill } from './frontmatter.js';
import type { SkillFs } from './fsFacade.js';

export type SkillMode = 'copy' | 'link';
export type SkillScope = 'global' | 'local';
export type ActionStatus = 'create' | 'update' | 'up-to-date' | 'blocked';

export interface PlanEntry {
  /** Agent name, or '(shared)' for the one shared copy in link mode. */
  agent: string;
  /** Human label (may combine agents that share a skills dir). */
  label: string;
  /** What applying this entry does. 'noop' entries are reported but never written. */
  op: 'write' | 'symlink' | 'noop' | 'remove';
  /** The file (write/remove) or symlink path (symlink) this entry acts on. */
  path: string;
  /** For symlink entries: the shared `testbotpro` dir the link points at. */
  linkTarget?: string;
  status: ActionStatus;
  reason?: string;
}

export interface InstallPlanInput {
  agents: AgentEntry[];
  mode: SkillMode;
  scope: SkillScope;
  ctx: PathCtx;
  fs: SkillFs;
  /** SKILL.md text to install. */
  sourceText: string;
  /** Overwrite a foreign or user-modified target. */
  force: boolean;
}

/** The skills directory an agent reads, for the given scope. */
export function skillsDirFor(
  agent: AgentEntry,
  scope: SkillScope,
  ctx: PathCtx,
  fs?: Pick<SkillFs, 'exists'>,
): string {
  return scope === 'global' ? agent.globalSkillsDir(ctx, fs) : localSkillsDir(agent, ctx);
}

/** Group agents that resolve to the same skills directory (they install once). */
function groupBySkillsDir(
  agents: AgentEntry[],
  scope: SkillScope,
  ctx: PathCtx,
  fs: SkillFs,
): { dir: string; agents: AgentEntry[] }[] {
  const groups = new Map<string, AgentEntry[]>();
  for (const a of agents) {
    const dir = skillsDirFor(a, scope, ctx, fs);
    const list = groups.get(dir);
    if (list) list.push(a);
    else groups.set(dir, [a]);
  }
  return [...groups.entries()].map(([dir, list]) => ({ dir, agents: list }));
}

function labelOf(agents: AgentEntry[]): string {
  return agents.map((a) => a.label).join(', ');
}

/** Classify a copy/shared write at `skillFile` (parent `skillDir`). */
function classifyWrite(
  fs: SkillFs,
  skillDir: string,
  skillFile: string,
  sourceText: string,
  force: boolean,
): { status: ActionStatus; reason?: string } {
  if (fs.lstatKind(skillDir) === 'symlink') {
    const linked = fs.readText(skillFile);
    if (linked !== null && isOurSkill(linked, SKILL_NAME)) {
      return { status: 'update', reason: 'replacing a shared symlink with a copy' };
    }
    return force
      ? { status: 'update', reason: 'overwriting a foreign symlink' }
      : { status: 'blocked', reason: 'a symlink to something else is here (use --force)' };
  }
  const existing = fs.readText(skillFile);
  if (existing === null) return { status: 'create' };
  if (!isOurSkill(existing, SKILL_NAME)) {
    return force
      ? { status: 'update', reason: 'overwriting a non-testbotpro file' }
      : { status: 'blocked', reason: 'a different file is here (use --force)' };
  }
  return existing === sourceText ? { status: 'up-to-date' } : { status: 'update' };
}

/** Classify a per-agent symlink (`skillDir` -> `sharedSkillDir`). */
function classifyLink(
  fs: SkillFs,
  skillDir: string,
  sharedSkillDir: string,
  force: boolean,
): { status: ActionStatus; reason?: string } {
  const kind = fs.lstatKind(skillDir);
  if (kind === 'none') return { status: 'create' };
  if (kind === 'symlink') {
    return fs.readlink(skillDir) === sharedSkillDir
      ? { status: 'up-to-date' }
      : { status: 'update', reason: 'repointing the symlink' };
  }
  const existing = fs.readText(join(skillDir, SKILL_FILENAME));
  if (existing !== null && isOurSkill(existing, SKILL_NAME)) {
    return { status: 'update', reason: 'replacing a copy with a symlink' };
  }
  return force
    ? { status: 'update', reason: 'overwriting an existing directory' }
    : { status: 'blocked', reason: 'a directory is here (use --force)' };
}

/** Compute the ordered list of actions an install/update would take. */
export function computeInstallPlan(input: InstallPlanInput): PlanEntry[] {
  const { agents, mode, scope, ctx, fs, sourceText, force } = input;
  const groups = groupBySkillsDir(agents, scope, ctx, fs);
  const entries: PlanEntry[] = [];

  if (mode === 'copy') {
    for (const g of groups) {
      const skillDir = join(g.dir, SKILL_NAME);
      const skillFile = join(skillDir, SKILL_FILENAME);
      const { status, reason } = classifyWrite(fs, skillDir, skillFile, sourceText, force);
      entries.push({
        agent: g.agents.map((a) => a.name).join('+'),
        label: labelOf(g.agents),
        op: status === 'up-to-date' || status === 'blocked' ? 'noop' : 'write',
        path: skillFile,
        status,
        reason,
      });
    }
    return entries;
  }

  // link mode: one shared real copy, each agent symlinks to it.
  const sharedDir = sharedSkillsDir(ctx, scope);
  const sharedSkillDir = join(sharedDir, SKILL_NAME);
  const sharedSkillFile = join(sharedSkillDir, SKILL_FILENAME);
  const shared = classifyWrite(fs, sharedSkillDir, sharedSkillFile, sourceText, force);
  entries.push({
    agent: '(shared)',
    label: `shared (${SKILL_NAME})`,
    op: shared.status === 'up-to-date' || shared.status === 'blocked' ? 'noop' : 'write',
    path: sharedSkillFile,
    status: shared.status,
    reason: shared.reason,
  });

  for (const g of groups) {
    if (g.dir === sharedDir) {
      entries.push({
        agent: g.agents.map((a) => a.name).join('+'),
        label: labelOf(g.agents),
        op: 'noop',
        path: sharedSkillDir,
        status: 'up-to-date',
        reason: 'reads the shared skill directly',
      });
      continue;
    }
    const skillDir = join(g.dir, SKILL_NAME);
    const { status, reason } = classifyLink(fs, skillDir, sharedSkillDir, force);
    entries.push({
      agent: g.agents.map((a) => a.name).join('+'),
      label: labelOf(g.agents),
      op: status === 'up-to-date' || status === 'blocked' ? 'noop' : 'symlink',
      path: skillDir,
      linkTarget: sharedSkillDir,
      status,
      reason,
    });
  }
  return entries;
}

/** A one-off plan for `--target <dir>`: a copy at `<dir>/testbotpro/SKILL.md`. */
export function computeTargetPlan(
  fs: SkillFs,
  targetDir: string,
  sourceText: string,
  force: boolean,
): PlanEntry[] {
  const skillDir = join(targetDir, SKILL_NAME);
  const skillFile = join(skillDir, SKILL_FILENAME);
  const { status, reason } = classifyWrite(fs, skillDir, skillFile, sourceText, force);
  return [
    {
      agent: '(target)',
      label: targetDir,
      op: status === 'up-to-date' || status === 'blocked' ? 'noop' : 'write',
      path: skillFile,
      status,
      reason,
    },
  ];
}

export interface UninstallPlanInput {
  scope: SkillScope;
  ctx: PathCtx;
  fs: SkillFs;
  /** Restrict to these agents; defaults to the whole registry. */
  agents?: AgentEntry[];
}

/**
 * Find every testbotpro skill install at the given scope (each agent dir plus the
 * shared dir) so uninstall can remove only OURS. A `testbotpro` dir holding a
 * foreign SKILL.md is never listed.
 */
export function computeUninstallPlan(input: UninstallPlanInput): PlanEntry[] {
  const { scope, ctx, fs } = input;
  const agents = input.agents ?? AGENT_REGISTRY;
  const dirs = new Set<string>();
  for (const a of agents) {
    if (scope === 'global' && a.allGlobalSkillsDirs) {
      for (const d of a.allGlobalSkillsDirs(ctx, fs)) dirs.add(d);
    } else {
      dirs.add(skillsDirFor(a, scope, ctx, fs));
    }
  }
  dirs.add(sharedSkillsDir(ctx, scope));

  const entries: PlanEntry[] = [];
  const seen = new Set<string>();
  for (const dir of dirs) {
    const skillDir = join(dir, SKILL_NAME);
    if (seen.has(skillDir)) continue;
    seen.add(skillDir);
    const kind = fs.lstatKind(skillDir);
    if (kind === 'none') continue;
    if (kind === 'symlink') {
      const linked = fs.readText(join(skillDir, SKILL_FILENAME));
      if (linked !== null && isOurSkill(linked, SKILL_NAME)) {
        entries.push({ agent: '', label: skillDir, op: 'remove', path: skillDir, status: 'update', reason: 'symlink' });
      }
      continue;
    }
    const existing = fs.readText(join(skillDir, SKILL_FILENAME));
    if (existing !== null && isOurSkill(existing, SKILL_NAME)) {
      entries.push({ agent: '', label: skillDir, op: 'remove', path: skillDir, status: 'update' });
    }
  }
  return entries;
}
