import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nodeFs } from '../src/skill/fsFacade.js';
import { runSkill, type SkillRunDeps } from '../src/skill/run.js';
import { promptsPicker } from '../src/skill/prompt.js';
import type { PathCtx } from '../src/skill/registry.js';

let home: string;
let proj: string;
let srcPath: string;
const SRC = '---\nname: testbotpro\nmetadata:\n  version: "0.2.0"\n---\nbody\n';

beforeAll(() => {
  const root = mkdtempSync(join(tmpdir(), 'tbp-skill-int-'));
  home = join(root, 'home');
  proj = join(root, 'proj');
  srcPath = join(root, 'SKILL.md');
  writeFileSync(srcPath, SRC);
});
afterAll(() => rmSync(join(home, '..'), { recursive: true, force: true }));

function deps(): SkillRunDeps {
  const ctx: PathCtx = { home, cwd: proj, env: {} };
  return {
    ctx,
    fs: nodeFs(),
    picker: promptsPicker(), // never invoked: interactive is false
    source: { text: SRC, path: srcPath, version: '0.2.0' },
    log: () => {},
    interactive: false,
  };
}

describe('runSkill against the real filesystem', () => {
  it('installs a real SKILL.md and a second run is up to date', async () => {
    const target = join(home, '.claude', 'skills', 'testbotpro', 'SKILL.md');

    const first = await runSkill({ agent: ['claude'] }, deps());
    expect(first.exitCode).toBe(0);
    expect(existsSync(target)).toBe(true);
    expect(readFileSync(target, 'utf8')).toBe(SRC);

    const second = await runSkill({ agent: ['claude'] }, deps());
    expect(second.applied).toHaveLength(0);
    expect(second.plan[0]!.status).toBe('up-to-date');

    const removed = await runSkill({ action: 'uninstall', agent: ['claude'] }, deps());
    expect(removed.applied.length).toBeGreaterThan(0);
    expect(existsSync(target)).toBe(false);
  });
});
