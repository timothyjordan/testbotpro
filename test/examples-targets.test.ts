import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isCliTarget, isE2ETarget, type TargetInput } from '../src/pipeline/types.js';

const examplePath = (name: string) => fileURLToPath(new URL(`../examples/${name}`, import.meta.url));

function loadTargets(name: string): TargetInput[] {
  const parsed = JSON.parse(readFileSync(examplePath(name), 'utf8')) as unknown;
  expect(Array.isArray(parsed)).toBe(true);
  return parsed as TargetInput[];
}

describe('examples/ target templates', () => {
  it('examples/targets.example.json is a valid unit target array', () => {
    const targets = loadTargets('targets.example.json');
    expect(targets.length).toBeGreaterThan(0);
    const first = targets[0]!;
    expect(isE2ETarget(first)).toBe(false);
    expect(isCliTarget(first)).toBe(false);
    expect(first.unit).toBeTruthy();
    expect(first.spec).toBeTruthy();
  });

  it('examples/targets.e2e-http.example.json is a valid e2e-http target array', () => {
    const targets = loadTargets('targets.e2e-http.example.json');
    expect(targets.length).toBeGreaterThan(0);
    const first = targets[0]!;
    expect(isE2ETarget(first)).toBe(true);
    if (!isE2ETarget(first)) return;
    expect(first.app.start.length).toBeGreaterThan(0);
    expect(first.app.appDir).toBeTruthy();
    expect(first.app.healthPath).toMatch(/^\//);
    expect(first.app.resetPath).toMatch(/^\//);
    expect(first.app.users.length).toBeGreaterThan(0);
    expect(first.app.contract.routes.length).toBeGreaterThan(0);
  });

  it('examples/targets.e2e-cli.example.json is a valid e2e-cli target array', () => {
    const targets = loadTargets('targets.e2e-cli.example.json');
    expect(targets.length).toBeGreaterThan(0);
    const first = targets[0]!;
    expect(isCliTarget(first)).toBe(true);
    if (!isCliTarget(first)) return;
    expect(first.cli.bin.length).toBeGreaterThan(0);
    expect(first.cli.appDir).toBeTruthy();
    expect(first.cli.contract.summary).toBeTruthy();
  });
});
