import { dirname } from 'node:path';
import { homedir } from 'node:os';
import { AGENT_REGISTRY, agentByName, type AgentEntry, type PathCtx } from './registry.js';
import { detectAgents, defaultAgents } from './detect.js';
import { nodeFs, type SkillFs } from './fsFacade.js';
import {
  computeInstallPlan,
  computeTargetPlan,
  computeUninstallPlan,
  type PlanEntry,
  type SkillMode,
  type SkillScope,
} from './plan.js';
import { promptsPicker, type Picker } from './prompt.js';
import { readSkillSource, type SkillSource } from './source.js';

export type SkillAction = 'install' | 'update' | 'uninstall';

export interface SkillRunOptions {
  action?: SkillAction;
  global?: boolean;
  local?: boolean;
  project?: boolean;
  link?: boolean;
  copy?: boolean;
  agent?: string[];
  target?: string;
  check?: boolean;
  force?: boolean;
  yes?: boolean;
  output?: 'text' | 'json';
}

export interface SkillRunDeps {
  ctx: PathCtx;
  fs: SkillFs;
  picker: Picker;
  source: SkillSource;
  log: (msg: string) => void;
  /** Whether we may prompt (a real TTY). Tests pass false or a scripted picker. */
  interactive: boolean;
}

export interface SkillRunResult {
  action: SkillAction;
  scope: SkillScope;
  mode: SkillMode;
  plan: PlanEntry[];
  applied: PlanEntry[];
  drift: boolean;
  cancelled: boolean;
  exitCode: number;
}

/** Build real deps for the CLI; tests inject their own. */
export function defaultDeps(opts: SkillRunOptions): SkillRunDeps {
  const fs = nodeFs();
  return {
    ctx: { home: homedir(), cwd: process.cwd(), env: process.env },
    fs,
    picker: promptsPicker(),
    source: readSkillSource(process.env),
    log: (m) => console.log(m),
    interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY) && !opts.yes,
  };
}

function resolveScope(opts: SkillRunOptions): SkillScope {
  return opts.project || opts.local ? 'local' : 'global';
}

function resolveAgentsFromNames(names: string[]): AgentEntry[] {
  return names.map((n) => {
    const a = agentByName(n);
    if (!a) {
      throw new Error(
        `unknown agent "${n}". Known: ${AGENT_REGISTRY.map((x) => x.name).join(', ')}`,
      );
    }
    return a;
  });
}

function applyEntry(entry: PlanEntry, fs: SkillFs, sourceText: string): void {
  if (entry.op === 'write') {
    const parent = dirname(entry.path);
    if (fs.lstatKind(parent) === 'symlink') fs.rm(parent); // convert a shared symlink into a real copy
    fs.writeText(entry.path, sourceText);
  } else if (entry.op === 'symlink' && entry.linkTarget) {
    fs.symlinkDir(entry.linkTarget, entry.path);
  } else if (entry.op === 'remove') {
    fs.rm(entry.path);
  }
}

function statusGlyph(s: PlanEntry['status']): string {
  return s === 'create' ? '+' : s === 'update' ? '~' : s === 'blocked' ? '!' : '=';
}

function renderPlan(plan: PlanEntry[], log: (m: string) => void, verb: string): void {
  for (const e of plan) {
    const who = e.agent && e.agent !== '(shared)' && e.agent !== '(target)' ? `${e.label}: ` : '';
    const reason = e.reason ? ` (${e.reason})` : '';
    log(`  ${statusGlyph(e.status)} ${verb} ${who}${e.path}${reason}`);
  }
}

export async function runSkill(opts: SkillRunOptions, deps: SkillRunDeps): Promise<SkillRunResult> {
  const action = opts.action ?? 'install';
  const scope = resolveScope(opts);
  const { ctx, fs, picker, source, log } = deps;

  if (action === 'uninstall') {
    const agents = opts.agent?.length ? resolveAgentsFromNames(opts.agent) : undefined;
    const plan = computeUninstallPlan({ scope, ctx, fs, agents });
    if (opts.output === 'json') log(JSON.stringify({ action, scope, plan }, null, 2));
    if (plan.length === 0) {
      if (opts.output !== 'json') log('Nothing to uninstall.');
      return base(action, scope, 'copy', plan, [], false, false, 0);
    }
    if (opts.output !== 'json') {
      log('Will remove the testbotpro skill from:');
      renderPlan(plan, log, 'remove');
    }
    if (opts.check) return base(action, scope, 'copy', plan, [], true, false, 0);
    if (deps.interactive && !opts.yes && !(await picker.confirm(`Remove ${plan.length} install(s)?`))) {
      return base(action, scope, 'copy', plan, [], true, true, 0);
    }
    for (const e of plan) applyEntry(e, fs, source.text);
    if (opts.output !== 'json') log(`Removed ${plan.length} install(s).`);
    return base(action, scope, 'copy', plan, plan, true, false, 0);
  }

  // install / update
  let mode: SkillMode = opts.link ? 'link' : 'copy';

  // --target: a single explicit directory, no detection or picker.
  if (opts.target) {
    const plan = computeTargetPlan(fs, opts.target, source.text, opts.force ?? false);
    return finishInstall(plan, action, scope, mode, opts, deps);
  }

  let agents: AgentEntry[];
  const canPrompt = deps.interactive && !opts.yes && !opts.check && !opts.agent?.length;
  if (opts.agent?.length) {
    agents = resolveAgentsFromNames(opts.agent);
  } else if (canPrompt) {
    const picked = await picker.selectAgents(detectAgents(ctx, fs), AGENT_REGISTRY);
    if (!picked || picked.length === 0) {
      log('No agents selected; nothing to do.');
      return base(action, scope, mode, [], [], false, true, 0);
    }
    agents = picked;
    if (!opts.link && !opts.copy) {
      const m = await picker.selectMode(mode);
      if (!m) return base(action, scope, mode, [], [], false, true, 0);
      mode = m;
    }
  } else {
    agents = defaultAgents(ctx, fs);
  }

  const plan = computeInstallPlan({
    agents,
    mode,
    scope,
    ctx,
    fs,
    sourceText: source.text,
    force: opts.force ?? false,
  });
  return finishInstall(plan, action, scope, mode, opts, deps);
}

async function finishInstall(
  plan: PlanEntry[],
  action: SkillAction,
  scope: SkillScope,
  mode: SkillMode,
  opts: SkillRunOptions,
  deps: SkillRunDeps,
): Promise<SkillRunResult> {
  const { fs, picker, source, log } = deps;
  const drift = plan.some((e) => e.status === 'create' || e.status === 'update');
  const blocked = plan.filter((e) => e.status === 'blocked');

  if (opts.output === 'json') {
    log(JSON.stringify({ action, scope, mode, plan }, null, 2));
  } else {
    log(`testbotpro skill (${mode}, ${scope}) <- ${source.path}`);
    renderPlan(plan, log, 'write');
    for (const b of blocked) log(`  blocked: ${b.path} ${b.reason ?? ''}`.trimEnd());
  }

  // --check / --dry-run: report drift, never write. Exit 1 if anything is out of date.
  if (opts.check) {
    if (opts.output !== 'json') log(drift || blocked.length ? 'Out of date.' : 'Up to date.');
    return base(action, scope, mode, plan, [], drift || blocked.length > 0, false, drift || blocked.length ? 1 : 0);
  }

  const actionable = plan.filter((e) => e.op === 'write' || e.op === 'symlink');
  if (actionable.length === 0) {
    if (opts.output !== 'json') log('Already up to date.');
    return base(action, scope, mode, plan, [], false, false, 0);
  }

  if (deps.interactive && !opts.yes) {
    const ok = await picker.confirm(`Apply ${actionable.length} change(s)?`);
    if (!ok) return base(action, scope, mode, plan, [], drift, true, 0);
  }

  for (const e of actionable) applyEntry(e, fs, source.text);
  if (opts.output !== 'json') log(`Installed the testbotpro skill (${actionable.length} change(s)).`);
  return base(action, scope, mode, plan, actionable, drift, false, 0);
}

function base(
  action: SkillAction,
  scope: SkillScope,
  mode: SkillMode,
  plan: PlanEntry[],
  applied: PlanEntry[],
  drift: boolean,
  cancelled: boolean,
  exitCode: number,
): SkillRunResult {
  return { action, scope, mode, plan, applied, drift, cancelled, exitCode };
}
