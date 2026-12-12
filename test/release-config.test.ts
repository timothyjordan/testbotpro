import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(import.meta.dirname, '..');

interface ReleasePleaseConfig {
  'include-v-in-tag'?: boolean;
  'include-component-in-tag'?: boolean;
  'last-release-sha'?: string;
  packages?: Record<
    string,
    {
      'package-name'?: string;
      'include-component-in-tag'?: boolean;
    }
  >;
}

const releasePleaseConfig = JSON.parse(
  readFileSync(resolve(REPO_ROOT, 'release-please-config.json'), 'utf8'),
) as ReleasePleaseConfig;

const publishWorkflow = readFileSync(
  resolve(REPO_ROOT, '.github', 'workflows', 'publish.yml'),
  'utf8',
);

const pkg = JSON.parse(readFileSync(resolve(REPO_ROOT, 'package.json'), 'utf8')) as {
  version: string;
};

function extractVerifyTagScript(workflowText: string): string {
  const lines = workflowText.split(/\r?\n/);
  const stepIndex = lines.findIndex((line) =>
    /^\s*-\s+name:\s+Verify dispatched tag matches package\.json version\s*$/.test(line),
  );
  if (stepIndex === -1) {
    throw new Error('Could not locate tag verification step in publish.yml');
  }

  let runIndex = -1;
  let runIndent = 0;
  for (let i = stepIndex + 1; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const match = /^(\s*)run:\s*\|\s*$/.exec(line);
    if (match) {
      runIndex = i;
      runIndent = (match[1] ?? '').length;
      break;
    }
    if (/^\s*-\s+/.test(line)) break;
  }
  if (runIndex === -1) {
    throw new Error('Could not locate run block for tag verification step in publish.yml');
  }

  const scriptLines: string[] = [];
  for (let i = runIndex + 1; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (line.trim() === '') {
      scriptLines.push('');
      continue;
    }
    const indent = (/^(\s*)/.exec(line)?.[1] ?? '').length;
    if (indent <= runIndent) break;
    scriptLines.push(line.slice(runIndent + 2));
  }
  return scriptLines.join('\n').trim();
}

describe('release tag format alignment (TJ-2259)', () => {
  it('configures release-please to create standard v<version> tags without component prefix', () => {
    expect(releasePleaseConfig['include-v-in-tag']).toBe(true);
    expect(releasePleaseConfig['include-component-in-tag']).toBe(false);
    expect(releasePleaseConfig.packages?.['.']?.['include-component-in-tag']).not.toBe(true);
    if (releasePleaseConfig['last-release-sha'] !== undefined) {
      expect(releasePleaseConfig['last-release-sha']).toMatch(/^[0-9a-f]{40}$/);
    }
  });

  it('accepts v$PKG_VERSION and legacy testbotpro-v$PKG_VERSION in publish.yml', () => {
    const script = extractVerifyTagScript(publishWorkflow);
    expect(script).toContain('v$PKG_VERSION');
    expect(script).toContain('testbotpro-v$PKG_VERSION');

    const runCheck = (dispatchTag: string) =>
      spawnSync('bash', ['-c', script], {
        cwd: REPO_ROOT,
        env: { ...process.env, DISPATCH_TAG: dispatchTag },
        encoding: 'utf8',
      });

    const standardTag = runCheck(`v${pkg.version}`);
    expect(standardTag.status, standardTag.stderr).toBe(0);

    const legacyTag = runCheck(`testbotpro-v${pkg.version}`);
    expect(legacyTag.status, legacyTag.stderr).toBe(0);

    for (const invalidTag of [
      'v0.0.0',
      pkg.version,
      `other-v${pkg.version}`,
      `v${pkg.version}-rc1`,
      '',
    ]) {
      const result = runCheck(invalidTag);
      expect(result.status, `expected '${invalidTag}' to fail`).toBe(1);
      expect(result.stderr).toContain(`Dispatched tag '${invalidTag}'`);
      expect(result.stderr).toContain(`v${pkg.version}`);
      expect(result.stderr).toContain(`testbotpro-v${pkg.version}`);
    }
  });
});
