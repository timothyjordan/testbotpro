import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractTestCode } from '../src/generate/extract.js';
import { buildUserContent, loadSystemPrompt } from '../src/generate/prompts.js';
import {
  registerLanguageAdapter,
  unregisterLanguageAdapter,
  type LanguageAdapter,
} from '../src/languages/index.js';
import { runJudge } from '../src/pipeline/judge.js';
import { listRequests } from '../src/pipeline/manifest.js';
import { runPlan } from '../src/pipeline/plan.js';
import type { GenerationRequestFile } from '../src/pipeline/types.js';

const WORK = join('.tmp-testbotpro', 'language-dispatch-test');
const FIXTURE_DIR = join(WORK, 'fixture');

const calls: string[] = [];

const mockAdapter: LanguageAdapter = {
  id: 'mocklang',
  extensions: ['.mock'],
  testFileExtension: '_test.mock',
  codeFenceLang: 'mock',
  subjectSpecifier: 'subject_mod',
  generateFacade(sourcePath: string) {
    calls.push(`facade:${sourcePath}`);
    return 'def double(x: int) -> int: ...';
  },
  async runUnitTest() {
    calls.push('runUnitTest');
    return {
      ran: true,
      cases: [
        { name: 'doubles positive numbers', status: 'passed' },
        {
          name: 'handles negative numbers',
          status: 'failed',
          failureMessage: 'AssertionError: expected -4, got 4',
        },
      ],
    };
  },
  lintBarrier() {
    calls.push('lintBarrier');
    return [];
  },
  extractTestBlocks() {
    calls.push('extractTestBlocks');
    return [{ name: 'handles negative numbers', text: 'assert double(-2) == -4' }];
  },
  classifyFailure() {
    calls.push('classifyFailure');
    return undefined;
  },
  loadSystemPrompt(mode) {
    return `MOCK SYSTEM PROMPT (${mode})`;
  },
  buildClosingInstruction(mode) {
    return `Write the mocklang ${mode} test now.`;
  },
  lintTestHygiene() {
    calls.push('lintTestHygiene');
    return [];
  },
};

describe('LanguageAdapter pipeline dispatch', () => {
  beforeAll(() => {
    if (existsSync(WORK)) rmSync(WORK, { recursive: true, force: true });
    mkdirSync(FIXTURE_DIR, { recursive: true });
    registerLanguageAdapter(mockAdapter);
  });

  afterAll(() => {
    unregisterLanguageAdapter('mocklang');
    if (existsSync(WORK)) rmSync(WORK, { recursive: true, force: true });
  });

  it('dispatches plan and judge through a registered non-TS adapter', async () => {
    calls.length = 0;
    const implPath = join(FIXTURE_DIR, 'math.mock');
    const specPath = join(FIXTURE_DIR, 'spec.md');
    writeFileSync(implPath, 'def double(x): return abs(x) * 2\n', 'utf8');
    writeFileSync(specPath, '# double\n\n## Should\n- double(-2) returns -4.\n', 'utf8');

    const workDir = join(WORK, 'run');
    const manifest = await runPlan({
      targets: [{ unit: 'double', impl: implPath, spec: specPath }],
      work: workDir,
      modes: ['adversarial'],
    });

    expect(manifest.units).toHaveLength(1);
    const u = manifest.units[0]!;
    expect(u.language).toBe('mocklang');
    expect(u.testPath).toBe(join('tests', 'double.adversarial_test.mock'));

    const req = JSON.parse(
      await readFile(join(workDir, u.requestPath), 'utf8'),
    ) as GenerationRequestFile;
    expect(req.language).toBe('mocklang');
    expect(req.importSpecifier).toBe('subject_mod');
    expect(req.facade).toBe('def double(x: int) -> int: ...');

    const requests = await listRequests(workDir);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      unit: 'double',
      mode: 'adversarial',
      language: 'mocklang',
      importSpecifier: 'subject_mod',
    });

    await writeFile(join(workDir, u.testPath), 'import subject_mod\n', 'utf8');
    const judged = await runJudge({ work: workDir, reproduce: 2 });

    expect(judged.findings).toHaveLength(1);
    expect(judged.findings[0]).toMatchObject({
      unit: 'double',
      classification: 'candidate-bug',
      failedRuns: 2,
      totalRuns: 2,
    });
    expect(calls).toContain('runUnitTest');
    expect(calls).toContain('lintBarrier');
    expect(calls).toContain('extractTestBlocks');
    expect(calls).toContain('classifyFailure');
    expect(calls).toContain('lintTestHygiene');
  });

  it('renders prompts using adapter metadata when language is specified', () => {
    expect(loadSystemPrompt('adversarial', 'mocklang')).toBe('MOCK SYSTEM PROMPT (adversarial)');
    const userContent = buildUserContent({
      unit: 'double',
      mode: 'adversarial',
      language: 'mocklang',
      specText: '- double(-2) returns -4',
      facade: 'def double(x: int) -> int: ...',
    });
    expect(userContent).toContain('Import it from the specifier `subject_mod`.');
    expect(userContent).toContain('```mock\n');
    expect(userContent).toContain('Write the mocklang adversarial test now.');
  });

  it('extractTestCode extracts fenced code blocks for any language tag and skips leading shell snippets', () => {
    const py = 'Here is the test:\n```python\nimport subject\n\ndef test_ok():\n    assert True\n```\n';
    expect(extractTestCode(py, 'python')).toBe('import subject\n\ndef test_ok():\n    assert True');

    const go = '```go\npackage subject_test\n```';
    expect(extractTestCode(go, 'go')).toBe('package subject_test');

    const bashThenTs =
      'Install first:\n```bash\npnpm add -D fast-check\n```\n\n```ts\nimport { it } from "vitest";\n```\n';
    expect(extractTestCode(bashThenTs)).toBe('import { it } from "vitest";');
    expect(extractTestCode(bashThenTs, 'ts')).toBe('import { it } from "vitest";');

    const unfencedGo = 'package subject_test\n\nimport "testing"';
    expect(extractTestCode(unfencedGo, 'go')).toBe(unfencedGo);

    const unfencedPy = 'from subject import double\n\ndef test_ok():\n    assert double(2) == 4';
    expect(extractTestCode(unfencedPy, 'python')).toBe(unfencedPy);
  });

  it('does not apply JS/Vitest failure heuristics when an adapter omits classifyFailure', async () => {
    const bareAdapter: LanguageAdapter = {
      ...mockAdapter,
      id: 'barelang',
      extensions: ['.bare'],
      testFileExtension: '_test.bare',
      classifyFailure: undefined,
      async runUnitTest() {
        return {
          ran: true,
          cases: [
            {
              name: 'reports missing module message from subject',
              status: 'failed',
              failureMessage: 'Cannot find module x',
            },
          ],
        };
      },
    };
    registerLanguageAdapter(bareAdapter);
    try {
      const implPath = join(FIXTURE_DIR, 'bare.bare');
      const specPath = join(FIXTURE_DIR, 'bare-spec.md');
      writeFileSync(implPath, 'stub\n', 'utf8');
      writeFileSync(specPath, '# bare\n\n## Should\n- does not fail.\n', 'utf8');

      const workDir = join(WORK, 'run-bare');
      const manifest = await runPlan({
        targets: [{ unit: 'bare', impl: implPath, spec: specPath }],
        work: workDir,
        modes: ['adversarial'],
      });
      await writeFile(join(workDir, manifest.units[0]!.testPath), 'test\n', 'utf8');

      const judged = await runJudge({ work: workDir, reproduce: 2 });
      expect(judged.findings).toHaveLength(1);
      expect(judged.findings[0]?.classification).toBe('candidate-bug');
    } finally {
      unregisterLanguageAdapter('barelang');
    }
  });
});
