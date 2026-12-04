import { describe, expect, it } from 'vitest';
import { defaultAgents, detectAgents } from '../src/skill/detect.js';
import type { PathCtx } from '../src/skill/registry.js';
import { FakeFs } from './skill.fakeFs.js';

const ctx: PathCtx = { home: '/home/u', cwd: '/proj', env: {} };

describe('detect', () => {
  it('detects only the agents whose config dir exists', () => {
    const fs = new FakeFs().seedDir('/home/u/.claude').seedDir('/home/u/.cursor');
    expect(detectAgents(ctx, fs).map((a) => a.name).sort()).toEqual(['claude', 'cursor']);
  });

  it('detects codex via CODEX_HOME override', () => {
    const fs = new FakeFs().seedDir('/custom/codex');
    const detected = detectAgents({ ...ctx, env: { CODEX_HOME: '/custom/codex' } }, fs);
    expect(detected.map((a) => a.name)).toEqual(['codex']);
  });

  it('detects Antigravity via ANTIGRAVITY_APP_DATA_DIR or ~/.gemini/jetski on remote VMs', () => {
    const envFs = new FakeFs().seedDir('/opt/antigravity');
    expect(
      detectAgents({ ...ctx, env: { ANTIGRAVITY_APP_DATA_DIR: '/opt/antigravity' } }, envFs).map(
        (a) => a.name,
      ),
    ).toEqual(['antigravity']);

    const jetskiFs = new FakeFs().seedDir('/home/u/.gemini/jetski');
    expect(detectAgents(ctx, jetskiFs).map((a) => a.name)).toEqual(['gemini', 'antigravity']);
  });

  it('falls back to the default agent when nothing is configured', () => {
    const fs = new FakeFs();
    expect(detectAgents(ctx, fs)).toEqual([]);
    expect(defaultAgents(ctx, fs).map((a) => a.name)).toEqual(['claude']);
  });
});
