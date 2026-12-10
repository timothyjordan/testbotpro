import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { clientId } from '../../src/telemetry.js';

const tempDirs: string[] = [];
const originalXdg = process.env.XDG_CONFIG_HOME;

function makeXdgDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tbp-telemetry-xdg-'));
  tempDirs.push(dir);
  process.env.XDG_CONFIG_HOME = dir;
  return dir;
}

afterEach(() => {
  if (originalXdg === undefined) {
    delete process.env.XDG_CONFIG_HOME;
  } else {
    process.env.XDG_CONFIG_HOME = originalXdg;
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('telemetry clientId persistence', () => {
  it('creates a stable UUID once and reuses it on subsequent calls', () => {
    const xdg = makeXdgDir();
    const first = clientId();
    const second = clientId();

    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(second).toBe(first);

    const onDisk = readFileSync(join(xdg, 'testbotpro', 'client-id'), 'utf8').trim();
    expect(onDisk).toBe(first);
  });

  it('reuses a pre-existing client-id without overwriting it', () => {
    const xdg = makeXdgDir();
    const dir = join(xdg, 'testbotpro');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'client-id'), 'existing-client-id\n', 'utf8');

    expect(clientId()).toBe('existing-client-id');
  });

  it('replaces an empty client-id file with a persisted UUID', () => {
    const xdg = makeXdgDir();
    const dir = join(xdg, 'testbotpro');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'client-id'), '', 'utf8');

    const first = clientId();
    const second = clientId();
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(second).toBe(first);
    expect(readFileSync(join(dir, 'client-id'), 'utf8').trim()).toBe(first);
  });
});
