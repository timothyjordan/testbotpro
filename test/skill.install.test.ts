import { describe, expect, it } from 'vitest';
import { runInstall, type InstallDeps } from '../src/skill/install.js';
import type { SkillRunDeps, SkillRunOptions, SkillRunResult } from '../src/skill/run.js';

const SKILL_RESULT: SkillRunResult = {
  action: 'install',
  scope: 'global',
  mode: 'copy',
  plan: [],
  applied: [],
  drift: false,
  cancelled: false,
  exitCode: 0,
};

// A stand-in for the real skill deps; runInstall only forwards it to runSkill,
// which is itself faked here, so the contents are never inspected.
const fakeSkillDeps = {} as unknown as SkillRunDeps;

function deps(over: Partial<InstallDeps> & { calls: string[] }): InstallDeps {
  return {
    globalInstall: () => {
      over.calls.push('global');
      return Promise.resolve();
    },
    runSkill: (_opts: SkillRunOptions, _d: SkillRunDeps) => {
      over.calls.push('skill');
      return Promise.resolve(SKILL_RESULT);
    },
    skillDeps: fakeSkillDeps,
    log: () => {},
    ...over,
  };
}

describe('runInstall', () => {
  it('installs globally first, then runs the skill installer, and returns its result', async () => {
    const calls: string[] = [];
    const result = await runInstall({ yes: true }, deps({ calls }));
    expect(calls).toEqual(['global', 'skill']);
    expect(result).toBe(SKILL_RESULT);
  });

  it('forwards the skill options through to runSkill', async () => {
    const calls: string[] = [];
    let seen: SkillRunOptions | undefined;
    await runInstall(
      { link: true, yes: true },
      deps({
        calls,
        runSkill: (opts) => {
          seen = opts;
          calls.push('skill');
          return Promise.resolve(SKILL_RESULT);
        },
      }),
    );
    expect(seen).toMatchObject({ link: true, yes: true });
  });

  it('does not run the skill installer when the global install fails', async () => {
    const calls: string[] = [];
    await expect(
      runInstall(
        {},
        deps({
          calls,
          globalInstall: () => {
            calls.push('global');
            return Promise.reject(new Error('npm boom'));
          },
        }),
      ),
    ).rejects.toThrow('npm boom');
    expect(calls).toEqual(['global']); // skill never reached
  });
});
