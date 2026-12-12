import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(import.meta.dirname, '..');

function readRepoFile(...segments: string[]): string {
  return readFileSync(resolve(REPO_ROOT, ...segments), 'utf8');
}

describe('open source community and governance files (TJ-2309)', () => {
  it('ships all required community, governance, and ownership files', () => {
    const requiredFiles = [
      'LICENSE',
      'NOTICE',
      'GOVERNANCE.md',
      'SUPPORT.md',
      'CONTRIBUTING.md',
      'CODE_OF_CONDUCT.md',
      'SECURITY.md',
      'CHANGELOG.md',
      '.github/CODEOWNERS',
      '.github/dependabot.yml',
      '.github/PULL_REQUEST_TEMPLATE.md',
      '.github/ISSUE_TEMPLATE/config.yml',
      '.github/ISSUE_TEMPLATE/bug_report.yml',
      '.github/ISSUE_TEMPLATE/feature_request.yml',
    ];

    for (const relPath of requiredFiles) {
      const fullPath = resolve(REPO_ROOT, relPath);
      expect(existsSync(fullPath), `expected ${relPath} to exist`).toBe(true);
      expect(readFileSync(fullPath, 'utf8').trim().length, `${relPath} is empty`).toBeGreaterThan(
        0,
      );
    }
  });

  it('includes LICENSE and NOTICE in package.json files for npm publishing', () => {
    const pkg = JSON.parse(readRepoFile('package.json')) as { files?: string[] };
    expect(pkg.files).toContain('LICENSE');
    expect(pkg.files).toContain('NOTICE');
  });

  it('keeps SECURITY.md Supported Versions table version-agnostic across 0.x releases', () => {
    const security = readRepoFile('SECURITY.md');
    expect(security).toMatch(/Latest `0\.x` minor release/i);
    expect(security).not.toMatch(/`0\.\d+\.x`/);
    expect(security).not.toMatch(/`< 0\.\d+\.\d+`/);
  });

  it('documents Conventional Commits, Apache-2.0 inbound licensing, and AI-assisted PR guidelines', () => {
    const contributing = readRepoFile('CONTRIBUTING.md');
    expect(contributing).toMatch(/Conventional Commits/i);
    expect(contributing).toMatch(/Section 5 of \[`LICENSE`\]/i);
    expect(contributing).toMatch(/AI-assisted contributions/i);

    const prTemplate = readRepoFile('.github', 'PULL_REQUEST_TEMPLATE.md');
    expect(prTemplate).toMatch(/Conventional Commits/i);
    expect(prTemplate).toMatch(/AI Assistance/i);
  });

  it('links community and governance policies from README.md', () => {
    const readme = readRepoFile('README.md');
    for (const file of [
      'CONTRIBUTING.md',
      'GOVERNANCE.md',
      'SUPPORT.md',
      'CODE_OF_CONDUCT.md',
      'SECURITY.md',
      'CHANGELOG.md',
      'LICENSE',
      'NOTICE',
    ]) {
      expect(readme, `README.md should link to ${file}`).toContain(file);
    }
  });

  it('configures Dependabot for npm and github-actions', () => {
    const dependabot = readRepoFile('.github', 'dependabot.yml');
    expect(dependabot).toMatch(/package-ecosystem:\s*["']?npm["']?/);
    expect(dependabot).toMatch(/package-ecosystem:\s*["']?github-actions["']?/);
  });

  it('enforces site:agents:check alongside check:agent-readability in CI', () => {
    const workflow = readRepoFile('.github', 'workflows', 'agent-readability.yml');
    expect(workflow).toContain('pnpm run site:agents:check');
    expect(workflow).toContain('pnpm run check:agent-readability');
  });
});
