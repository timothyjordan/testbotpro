import { execFile } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const BIN = fileURLToPath(new URL('../bin/testbotpro.mjs', import.meta.url));
const REPO = fileURLToPath(new URL('..', import.meta.url));

/**
 * A valid target, so mode validation is actually reached: the CLI resolves
 * targets BEFORE validating --modes, so `plan --modes bogus` with no targets
 * reports the missing-targets error and never looks at the mode.
 */
const TARGETS = 'examples/targets.example.json';

/**
 * Guards the `--modes` help text against drifting from what the parser accepts.
 *
 * The oracle is specs/cli-modes.spec.md, authored from the declared PlannableMode
 * type and the documented CLI surface; the assertions below were written by a
 * clean subagent that never saw src/cli.ts. Through 0.4.0 the help string was
 * hardcoded as "generation modes (adversarial, property)" while the parser
 * accepted five modes, so e2e-http, e2e-browser, and e2e-cli were real but
 * undiscoverable (TJ-1455).
 *
 * Scope note: this covers the NAME agreement between help text, the parser's
 * error message, and the spec's mode list. Whether a given mode can be planned
 * against a given target depends on target kind (a unit target cannot be planned
 * as e2e-http), which modes.test.ts and the e2e pipeline tests cover.
 */

/** The complete supported set, per specs/cli-modes.spec.md. */
const SUPPORTED_MODES = ['adversarial', 'property', 'e2e-http', 'e2e-browser', 'e2e-cli'] as const;

/** Deliberately not plannable: planning it would ship implementation source. */
const NOT_PLANNABLE = 'baseline';

async function run(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync('node', [BIN, ...args], { cwd: REPO });
    return { code: 0, stdout, stderr };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    return { code: e.code ?? 1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
  }
}

/** Plan with a real target and a throwaway work dir, so only the mode is under test. */
async function planWithModes(modes: string) {
  const work = await mkdtemp(join(tmpdir(), 'tbp-modes-'));
  return run(['plan', '--targets', TARGETS, '--work', work, '--modes', modes]);
}

/**
 * The slice of help output documenting `--modes`: from the line naming it
 * through the line before the next flag entry, so a mode name mentioned under
 * some other flag cannot satisfy the assertion.
 */
function modesHelpSection(help: string): string {
  const lines = help.split('\n');
  const start = lines.findIndex((line) => line.includes('--modes'));
  if (start === -1) return '';
  const isNextFlagEntry = (line: string) => /^\s{0,10}-{1,2}[A-Za-z]/.test(line);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (isNextFlagEntry(lines[i]!)) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join('\n');
}

/** Whole-word-ish presence, so `e2e-cli` does not satisfy a probe for `e2e`. */
function mentionsMode(text: string, mode: string): boolean {
  const escaped = mode.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
  return new RegExp(`(^|[^A-Za-z0-9-])${escaped}([^A-Za-z0-9-]|$)`).test(text);
}

describe('plan --help documents the generation modes', () => {
  it('exits 0 and writes usage to stdout', async () => {
    const { code, stdout } = await run(['plan', '--help']);
    expect(code).toBe(0);
    expect(stdout).toMatch(/usage/i);
  });

  it('documents a --modes flag', async () => {
    const { stdout } = await run(['plan', '--help']);
    expect(stdout).toContain('--modes');
    expect(modesHelpSection(stdout).length).toBeGreaterThan(0);
  });

  for (const mode of SUPPORTED_MODES) {
    it(`names '${mode}' in the --modes entry`, async () => {
      const { stdout } = await run(['plan', '--help']);
      const section = modesHelpSection(stdout);
      expect(
        mentionsMode(section, mode),
        `'${mode}' is a supported mode but is missing from the --modes help entry:\n${section}`,
      ).toBe(true);
    });
  }

  it(`does not advertise '${NOT_PLANNABLE}', which is deliberately not plannable`, async () => {
    const { stdout } = await run(['plan', '--help']);
    expect(mentionsMode(modesHelpSection(stdout), NOT_PLANNABLE)).toBe(false);
  });
});

describe('an unknown mode is rejected with a usable message', () => {
  it('fails instead of being silently ignored', async () => {
    const { code, stderr } = await planWithModes('definitely-not-a-mode');
    expect(code).not.toBe(0);
    expect(stderr.trim().length).toBeGreaterThan(0);
  });

  it('names the offending mode', async () => {
    const { stderr } = await planWithModes('definitely-not-a-mode');
    expect(stderr).toContain('definitely-not-a-mode');
  });

  for (const mode of SUPPORTED_MODES) {
    it(`names valid mode '${mode}' so the call can be corrected`, async () => {
      const { stderr } = await planWithModes('definitely-not-a-mode');
      expect(
        mentionsMode(stderr, mode),
        `the error must name valid mode '${mode}':\n${stderr}`,
      ).toBe(true);
    });
  }

  it(`does not offer '${NOT_PLANNABLE}' as a correction`, async () => {
    const { stderr } = await planWithModes('definitely-not-a-mode');
    expect(mentionsMode(stderr, NOT_PLANNABLE)).toBe(false);
  });

  it('rejects a bad entry mixed into a CSV of otherwise valid modes', async () => {
    const { code, stderr } = await planWithModes('adversarial,property,nope');
    expect(code).not.toBe(0);
    expect(stderr).toContain('nope');
  });
});

describe('help text and the parser error agree on the mode list', () => {
  it('every mode named in help is named in the rejection message, and vice versa', async () => {
    const { stdout } = await run(['plan', '--help']);
    const { stderr } = await planWithModes('definitely-not-a-mode');
    const section = modesHelpSection(stdout);

    // Both surfaces must describe the same set. Either drifting from the spec
    // list, or from each other, fails here.
    for (const mode of SUPPORTED_MODES) {
      expect(mentionsMode(section, mode), `help omits '${mode}'`).toBe(true);
      expect(mentionsMode(stderr, mode), `error message omits '${mode}'`).toBe(true);
    }
  });
});
