import { AGENT_REGISTRY, agentByName, DEFAULT_AGENT, type AgentEntry, type PathCtx } from './registry.js';
import type { SkillFs } from './fsFacade.js';

/** Registry agents that look configured on this machine (any detect dir exists). */
export function detectAgents(ctx: PathCtx, fs: SkillFs): AgentEntry[] {
  return AGENT_REGISTRY.filter((a) => a.detectDirs(ctx).some((d) => fs.exists(d)));
}

/**
 * The agents to act on when the user did not pass `--agent`: the detected set, or
 * the single default agent when nothing is detected (a fresh machine still gets a
 * sensible install target rather than a no-op).
 */
export function defaultAgents(ctx: PathCtx, fs: SkillFs): AgentEntry[] {
  const detected = detectAgents(ctx, fs);
  if (detected.length > 0) return detected;
  const fallback = agentByName(DEFAULT_AGENT);
  return fallback ? [fallback] : [];
}
