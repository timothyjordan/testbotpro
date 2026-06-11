import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { E2ETargetSpec } from '../src/e2e/contract.js';
import { browserAvailable, runGeneratedBrowserTest } from '../src/sandbox/executeBrowser.js';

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
