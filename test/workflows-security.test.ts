import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const WORKFLOWS_DIR = resolve(import.meta.dirname, '..', '.github', 'workflows');

function loadWorkflows(): Array<{ name: string; content: string }> {
  return readdirSync(WORKFLOWS_DIR)
    .filter((f) => f.endsWith('.yml') || f.endsWith('.yaml'))
    .sort()
    .map((name) => ({ name, content: readFileSync(join(WORKFLOWS_DIR, name), 'utf8') }));
}

function hasScopedPermissions(content: string): boolean {
  const lines = content.split('\n');
  if (lines.some((line) => /^permissions:/.test(line))) return true;

  let inJobs = false;
  let jobIndent: number | null = null;
  let currentJobHasPermissions = false;
  let jobCount = 0;

  for (const raw of lines) {
    const line = raw.replace(/\r$/, '');
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;

    if (!inJobs) {
      if (/^jobs:\s*$/.test(line)) inJobs = true;
      continue;
    }

    const indent = (/^(\s*)/.exec(line)?.[1] ?? '').length;
    if (indent === 0) break;

    if (jobIndent === null || indent === jobIndent) {
      if (jobCount > 0 && !currentJobHasPermissions) return false;
      if (/^[A-Za-z0-9_-]+:\s*$/.test(trimmed)) {
        jobIndent = indent;
        jobCount += 1;
        currentJobHasPermissions = false;
      }
      continue;
    }

    if (indent > jobIndent && /^permissions:/.test(trimmed)) {
      currentJobHasPermissions = true;
    }
  }

  return jobCount > 0 && currentJobHasPermissions;
}

describe('GitHub Actions workflow hardening (TJ-2225)', () => {
  it('pins every external action to a 40-character commit SHA', () => {
    for (const { name, content } of loadWorkflows()) {
      const usesLines = content
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.startsWith('- uses:') || line.startsWith('uses:'));
      expect(usesLines.length, `${name} should declare at least one action`).toBeGreaterThan(0);
      for (const line of usesLines) {
        const ref = (line.replace(/^-?\s*uses:\s*/, '').split('#')[0] ?? '').trim();
        if (ref.startsWith('./')) continue;
        expect(ref, `${name}: ${ref} must be pinned to a 40-char commit SHA`).toMatch(/@[0-9a-f]{40}$/);
      }
    }
  });

  it('declares top-level permissions or per-job permissions on every job', () => {
    for (const { name, content } of loadWorkflows()) {
      expect(hasScopedPermissions(content), `${name} must declare top-level permissions or permissions on every job`).toBe(
        true,
      );
    }

    const unguardedSecondJob = [
      'name: test',
      'on: push',
      'jobs:',
      '  first:',
      '    permissions:',
      '      contents: read',
      '    runs-on: ubuntu-latest',
      '  second:',
      '    runs-on: ubuntu-latest',
    ].join('\n');
    expect(hasScopedPermissions(unguardedSecondJob)).toBe(false);
  });

  it('never interpolates workflow_dispatch inputs directly inside run blocks', () => {
    for (const { name, content } of loadWorkflows()) {
      const lines = content.split('\n');
      let inRunBlock = false;
      let runIndent = 0;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        const runMatch = /^(\s*)(?:-\s+)?run:\s*(.*)$/.exec(line);
        if (runMatch) {
          const inlineBody = (runMatch[2] ?? '').trim();
          if (inlineBody === '|' || inlineBody === '>' || inlineBody === '|-' || inlineBody === '>-') {
            inRunBlock = true;
            runIndent = (runMatch[1] ?? '').length;
          } else {
            expect(inlineBody, `${name}:${i + 1} interpolates inputs in run`).not.toMatch(
              /\$\{\{\s*(?:github\.event\.)?inputs\./,
            );
            inRunBlock = false;
          }
          continue;
        }
        if (inRunBlock) {
          if (line.trim() === '') continue;
          const indent = (/^(\s*)/.exec(line)?.[1] ?? '').length;
          if (indent <= runIndent) {
            inRunBlock = false;
          } else {
            expect(line, `${name}:${i + 1} interpolates inputs in run block`).not.toMatch(
              /\$\{\{\s*(?:github\.event\.)?inputs\./,
            );
          }
        }
      }
    }
  });

  it('does not install floating npm@latest in publish.yml', () => {
    const publish = loadWorkflows().find((w) => w.name === 'publish.yml');
    expect(publish).toBeDefined();
    expect(publish!.content).not.toMatch(/npm@latest/);
  });
});
