import type { AgentEntry } from './registry.js';
import type { SkillMode } from './plan.js';

/**
 * The interactive surface, injected so `run` is tested with a scripted fake and
 * never blocks on a TTY. The real implementation (`promptsPicker`) is built on the
 * `prompts` library, lazy-loaded so non-interactive runs (`-y` / flags) never pull
 * it in.
 */
export interface Picker {
  /** Multi-select over all agents (detected ones pre-checked). Null = cancelled. */
  selectAgents(detected: AgentEntry[], all: AgentEntry[]): Promise<AgentEntry[] | null>;
  /** Choose copy vs shared-symlink. Null = cancelled. */
  selectMode(initial: SkillMode): Promise<SkillMode | null>;
  /** Final go/no-go after the plan is shown. */
  confirm(message: string): Promise<boolean>;
}

export function promptsPicker(): Picker {
  return {
    async selectAgents(detected, all) {
      const { default: prompts } = await import('prompts');
      const detectedNames = new Set(detected.map((a) => a.name));
      const res = (await prompts({
        type: 'multiselect',
        name: 'agents',
        message: 'Install the testbotpro skill for',
        instructions: false,
        hint: '- space to toggle, enter to confirm',
        choices: all.map((a) => ({
          title: a.label,
          value: a.name,
          selected: detectedNames.has(a.name),
        })),
      })) as { agents?: string[] };
      if (!res.agents) return null;
      return all.filter((a) => res.agents!.includes(a.name));
    },
    async selectMode(initial) {
      const { default: prompts } = await import('prompts');
      const res = (await prompts({
        type: 'select',
        name: 'mode',
        message: 'How should it be installed',
        initial: initial === 'link' ? 1 : 0,
        choices: [
          { title: 'A copy in each agent directory', value: 'copy' },
          { title: 'One shared copy, symlinked from each agent (.agents/skills)', value: 'link' },
        ],
      })) as { mode?: SkillMode };
      return res.mode ?? null;
    },
    async confirm(message) {
      const { default: prompts } = await import('prompts');
      const res = (await prompts({
        type: 'confirm',
        name: 'ok',
        message,
        initial: true,
      })) as { ok?: boolean };
      return res.ok === true;
    },
  };
}
