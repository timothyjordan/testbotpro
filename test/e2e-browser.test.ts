import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { E2ETargetSpec } from '../src/e2e/contract.js';
import { FixtureGenerator } from '../src/generate/fixture.js';
import { blockingFindings } from '../src/pipeline/gate.js';
import { runGenerate } from '../src/pipeline/generate.js';
import { runJudge } from '../src/pipeline/judge.js';
import { runPlan } from '../src/pipeline/plan.js';
import {
  browserAvailable,
  resolvePlaywrightBin,
  runGeneratedBrowserTest,
} from '../src/sandbox/executeBrowser.js';

const HAS_BROWSER = await browserAvailable();

const appDir = (variant: 'buggy' | 'correct') =>
  fileURLToPath(new URL(`../benchmark/apps/notes/${variant}`, import.meta.url));

function target(variant: 'buggy' | 'correct'): E2ETargetSpec {
  return {
    start: ['node', 'server.mjs'],
    appDir: appDir(variant),
    healthPath: '/__test/health',
    resetPath: '/__test/reset',
    users: [{ handle: 'alice', owns: ['n1', 'n2'] }],
    contract: {
      baseScheme: 'session-cookie',
      loginPath: '/login',
      routes: [{ method: 'GET', path: '/', auth: 'public', summary: 'app UI' }],
    },
  };
}

// A spec a user-observable adversary would write: sign in via the UI and assert
// the signed-in view shows the user's own notes; an unknown user sees an error.
const UI_SPEC = `
import { test, expect } from '@playwright/test';
test('a signed-in user sees their own notes', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('handle').fill('alice');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByTestId('who')).toContainText('alice');
  await expect(page.getByTestId('note')).toHaveCount(2);
});
test('an unknown user is shown an error', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('handle').fill('nobody');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByTestId('error')).toBeVisible();
});
`;

// A spec whose expectation contradicts the app (wrong note count) — must report
// as a failed case, proving the executor surfaces UI-observable failures.
const WRONG_SPEC = `
import { test, expect } from '@playwright/test';
test('wrong note count', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('handle').fill('alice');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByTestId('note')).toHaveCount(99);
});
`;

it('browserAvailable returns a boolean', async () => {
  expect(typeof (await browserAvailable())).toBe('boolean');
});

it('resolvePlaywrightBin falls back to workspace cwd when missing from projectRoot', () => {
  const emptyProject = mkdtempSync(join(tmpdir(), 'tbp-pw-proj-'));
  const workspaceDir = mkdtempSync(join(tmpdir(), 'tbp-pw-cwd-'));
  try {
    const binName = process.platform === 'win32' ? 'playwright.cmd' : 'playwright';
    const binDir = join(workspaceDir, 'node_modules', '.bin');
    mkdirSync(binDir, { recursive: true });
    writeFileSync(join(binDir, binName), '', 'utf8');

    const resolved = resolvePlaywrightBin(emptyProject, workspaceDir);
    expect(resolved).toEqual({ bin: join(binDir, binName), cwd: workspaceDir });
  } finally {
    rmSync(emptyProject, { recursive: true, force: true });
    rmSync(workspaceDir, { recursive: true, force: true });
  }
});

it('runJudge emits a non-blocking environment finding when all runs return ran: false', async () => {
  const work = mkdtempSync(join(tmpdir(), 'tbp-judge-env-'));
  try {
    const broken = target('correct');
    broken.start = ['node', 'does-not-exist.mjs'];
    await runPlan({
      targets: [
        {
          kind: 'e2e-http',
          unit: 'notes-ui',
          spec: fileURLToPath(
            new URL('../benchmark/corpus/e2e-mini/notes-bola/spec.md', import.meta.url),
          ),
          app: broken,
        },
      ],
      modes: ['e2e-browser'],
      work,
    });
    await runGenerate({ work }, new FixtureGenerator({ 'notes-ui:e2e-browser': UI_SPEC }));
    const judged = await runJudge({ work, reproduce: 2 });

    expect(judged.findings).toHaveLength(1);
    const envFinding = judged.findings[0]!;
    expect(envFinding.classification).toBe('environment');
    expect(envFinding.confidence).toBeLessThanOrEqual(0.3);
    expect(envFinding.failureMessage).toBeTruthy();
    expect(blockingFindings(judged.findings)).toHaveLength(0);

    const md = await readFile(join(work, 'findings.md'), 'utf8');
    expect(md).toMatch(/environment/i);
    const sarif = JSON.parse(await readFile(join(work, 'findings.sarif'), 'utf8'));
    expect(sarif.runs[0].results).toHaveLength(1);
    expect(sarif.runs[0].results[0].ruleId).toBe('environment');
    expect(sarif.runs[0].results[0].level).toBe('note');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}, 30_000);

it('degrades to a non-result when the app cannot boot', async () => {
  const broken = target('correct');
  broken.start = ['node', 'does-not-exist.mjs'];
  const runs = await runGeneratedBrowserTest({ testCode: UI_SPEC, target: broken, reproduce: 2 });
  expect(runs).toHaveLength(2);
  expect(runs.every((r) => !r.ran && r.cases.length === 0)).toBe(true);
}, 30_000);

describe.skipIf(!HAS_BROWSER)('runGeneratedBrowserTest (drives a real browser)', () => {
  it('drives the UI and passes the spec against the app', async () => {
    const runs = await runGeneratedBrowserTest({
      testCode: UI_SPEC,
      target: target('correct'),
      reproduce: 1,
    });
    expect(runs[0]!.ran).toBe(true);
    expect(runs[0]!.cases.length).toBe(2);
    expect(runs[0]!.cases.every((c) => c.status === 'passed')).toBe(true);
  }, 120_000);

  it('reports a contradicted UI expectation as a failed case', async () => {
    const runs = await runGeneratedBrowserTest({
      testCode: WRONG_SPEC,
      target: target('correct'),
      reproduce: 2,
    });
    expect(runs.every((r) => r.ran)).toBe(true);
    expect(runs.every((r) => r.cases[0]?.status === 'failed')).toBe(true);
    expect(runs[0]!.cases[0]?.name).toMatch(/wrong note count/);
  }, 120_000);
});
