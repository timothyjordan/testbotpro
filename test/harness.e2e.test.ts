import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cliEntry = resolve(repoRoot, 'src/cli.ts');
const tsxImport = pathToFileURL(require.resolve('tsx')).href;
const bundledSkill = readFileSync(resolve(repoRoot, 'SKILL.md'), 'utf8');

interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Run the real CLI in a child process with an isolated HOME and clean harness env. */
async function runCli(
  args: string[],
  opts: { home: string; cwd: string; env?: Record<string, string | undefined> },
): Promise<CliResult> {
  const cleanEnv: Record<string, string | undefined> = {
    ...process.env,
    HOME: opts.home,
    USERPROFILE: opts.home,
    // Strip host harness overrides so tests behave identically on desktop, CI, and Antigravity VMs.
    ANTIGRAVITY_APP_DATA_DIR: undefined,
    CLAUDE_CONFIG_DIR: undefined,
    CODEX_HOME: undefined,
    XDG_CONFIG_HOME: undefined,
    TESTBOTPRO_HARNESS: undefined,
    TESTBOTPRO_SKILL_SOURCE: undefined,
    ...opts.env,
  };
  // Node rejects undefined values in env in strict typings; delete them before spawning.
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(cleanEnv)) {
    if (v !== undefined) env[k] = v;
  }

  try {
    const { stdout, stderr } = await execFileAsync(
      process.execPath,
      ['--import', tsxImport, cliEntry, ...args],
      { cwd: opts.cwd, env, timeout: 30_000 },
    );
    return { code: 0, stdout, stderr };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    return {
      code: typeof e.code === 'number' ? e.code : 1,
      stdout: e.stdout ?? '',
      stderr: e.stderr ?? '',
    };
  }
}

let tmpRoot: string;

beforeAll(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), 'tbp-harness-e2e-'));
});

afterAll(() => {
  rmSync(tmpRoot, { recursive: true, force: true });
});

describe('CLI E2E: capabilities across the 4 runtime harnesses', () => {
  it('lists all 4 runtime harnesses plus unknown when called without --harness', async () => {
    const home = join(tmpRoot, 'cap-all');
    mkdirSync(home, { recursive: true });
    const res = await runCli(['capabilities'], { home, cwd: home });
    expect(res.code).toBe(0);
    const parsed = JSON.parse(res.stdout) as Record<string, unknown>;
    expect(Object.keys(parsed)).toEqual(
      expect.arrayContaining(['claude-code', 'antigravity', 'codex', 'cursor', 'unknown']),
    );
  }, 30_000);

  it.each([
    { harness: 'claude-code', cleanSubagent: true, fileDeny: true, confidenceCap: 1 },
    { harness: 'antigravity', cleanSubagent: true, fileDeny: false, confidenceCap: 1 },
    { harness: 'codex', cleanSubagent: false, fileDeny: false, confidenceCap: 0.7 },
    { harness: 'cursor', cleanSubagent: false, fileDeny: false, confidenceCap: 0.7 },
    { harness: 'unrecognized-agent', cleanSubagent: false, fileDeny: false, confidenceCap: 0.6 },
  ])(
    'reports expected capabilities for --harness $harness',
    async ({ harness, cleanSubagent, fileDeny, confidenceCap }) => {
      const home = join(tmpRoot, `cap-${harness}`);
      mkdirSync(home, { recursive: true });
      const res = await runCli(['capabilities', '--harness', harness], { home, cwd: home });
      expect(res.code).toBe(0);
      const parsed = JSON.parse(res.stdout) as {
        cleanSubagent: boolean;
        fileDeny: boolean;
        confidenceCap: number;
      };
      expect(parsed.cleanSubagent).toBe(cleanSubagent);
      expect(parsed.fileDeny).toBe(fileDeny);
      expect(parsed.confidenceCap).toBe(confidenceCap);
    },
    30_000,
  );
});

describe('CLI E2E: skill auto-detect, install, check, and uninstall for the 4 runtime harnesses', () => {
  it.each([
    {
      label: 'claude-code',
      seedDirs: ['.claude'],
      env: {},
      expectedSkillRel: '.claude/skills/testbotpro/SKILL.md',
    },
    {
      label: 'antigravity (desktop)',
      seedDirs: ['.gemini/antigravity'],
      env: {},
      expectedSkillRel: '.gemini/antigravity/skills/testbotpro/SKILL.md',
    },
    {
      label: 'antigravity (remote VM)',
      seedDirs: ['opt-antigravity'],
      envFromHome: (h: string) => ({ ANTIGRAVITY_APP_DATA_DIR: join(h, 'opt-antigravity') }),
      expectedSkillRel: '.gemini/skills/testbotpro/SKILL.md',
    },
    {
      label: 'codex',
      seedDirs: ['.codex'],
      env: {},
      expectedSkillRel: '.codex/skills/testbotpro/SKILL.md',
    },
    {
      label: 'cursor',
      seedDirs: ['.cursor'],
      env: {},
      expectedSkillRel: '.cursor/skills/testbotpro/SKILL.md',
    },
  ])(
    'installs, checks, and uninstalls SKILL.md end-to-end for $label',
    async ({ label, seedDirs, env, envFromHome, expectedSkillRel }) => {
      const slug = label.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
      const home = join(tmpRoot, `skill-${slug}`);
      const cwd = join(home, 'proj');
      mkdirSync(cwd, { recursive: true });
      for (const dir of seedDirs) {
        mkdirSync(join(home, dir), { recursive: true });
      }
      const runEnv = envFromHome ? envFromHome(home) : env;
      const expectedFile = join(home, expectedSkillRel);

      // Install via auto-detection (no --agent flag).
      const install = await runCli(['skill', '-y'], { home, cwd, env: runEnv });
      expect(install.code, install.stderr).toBe(0);
      expect(existsSync(expectedFile)).toBe(true);
      expect(readFileSync(expectedFile, 'utf8')).toBe(bundledSkill);

      // Verify --check reports up-to-date (exit 0).
      const check = await runCli(['skill', '--check'], { home, cwd, env: runEnv });
      expect(check.code, check.stderr).toBe(0);

      // Uninstall and verify the file is removed.
      const uninstall = await runCli(['skill', 'uninstall', '-y'], { home, cwd, env: runEnv });
      expect(uninstall.code, uninstall.stderr).toBe(0);
      expect(existsSync(expectedFile)).toBe(false);
    },
    60_000,
  );
});
