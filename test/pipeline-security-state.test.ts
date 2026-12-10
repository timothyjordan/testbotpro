import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractTestCode } from '../src/generate/extract.js';
import type { TestGenerator } from '../src/generate/types.js';
import { readCatchLog, recordCatches } from '../src/pipeline/catches.js';
import { listClassifyRequests, runClassify } from '../src/pipeline/classify.js';
import { blockingFindings, shouldFail } from '../src/pipeline/gate.js';
import { runGenerate } from '../src/pipeline/generate.js';
import { runJudge } from '../src/pipeline/judge.js';
import { listRequests, readManifest } from '../src/pipeline/manifest.js';
import { assertSafeUnitName, resolveInside } from '../src/pipeline/paths.js';
import { runPlan } from '../src/pipeline/plan.js';
import { runReport } from '../src/pipeline/report.js';
import {
  resolveNodeModulesPackageDir,
  resolvePackageTarget,
} from '../src/pipeline/resolvePackage.js';
import { MANIFEST_VERSION, type JudgeUnitResult } from '../src/pipeline/types.js';
import type { Finding } from '../src/triage/types.js';

const execFileAsync = promisify(execFile);
const REPO = fileURLToPath(new URL('..', import.meta.url));
const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const corpus = (p: string) =>
  fileURLToPath(new URL(`../benchmark/corpus/ts-mini/${p}`, import.meta.url));

async function runCli(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync('pnpm', ['exec', 'tsx', CLI, ...args], {
      cwd: REPO,
    });
    return { code: 0, stdout, stderr };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    return { code: e.code ?? 1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
  }
}

let root: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'tbp-sec-state-'));
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function makeFinding(over: Partial<Finding> = {}): Finding {
  return {
    unit: 'clamp',
    mode: 'adversarial',
    id: 'clamp.adversarial.0',
    testName: 'never exceeds max',
    classification: 'candidate-bug',
    failedRuns: 3,
    totalRuns: 3,
    specFidelity: { assertedLiterals: [], unsupportedLiterals: [] },
    confidence: 0.85,
    ...over,
  };
}

describe('AUD-011: pipeline work-dir path traversal protection', () => {
  it('assertSafeUnitName accepts safe identifiers (including # and $) and rejects traversal segments', () => {
    expect(() => assertSafeUnitName('clamp')).not.toThrow();
    expect(() => assertSafeUnitName('my_unit-1.2')).not.toThrow();
    expect(() => assertSafeUnitName('Container#push')).not.toThrow();
    expect(() => assertSafeUnitName('Container.static')).not.toThrow();
    expect(() => assertSafeUnitName('$parse')).not.toThrow();

    for (const bad of ['', '.', '..', '../evil', 'a/b', 'a\\b', 'unit name', 'a..b/c', 'a\0b']) {
      expect(() => assertSafeUnitName(bad)).toThrow(/invalid unit name/i);
    }
  });

  it('resolveInside keeps paths strictly inside root', () => {
    const base = join(root, 'inside-check');
    expect(resolveInside(base, 'requests/clamp.adversarial.json')).toBe(
      join(base, 'requests', 'clamp.adversarial.json'),
    );
    expect(() => resolveInside(base, '../outside.json')).toThrow(/escapes root/);
    expect(() => resolveInside(base, '/etc/passwd')).toThrow(/escapes root/);
    expect(() => resolveInside(base, '.')).toThrow(/escapes root/);
  });

  it('runPlan rejects a target with a path-traversal unit name and accepts member units like Container#push', async () => {
    const work = join(root, 'plan-traversal');
    await expect(
      runPlan({
        targets: [{ unit: '../escape', impl: corpus('clamp/buggy.ts'), spec: corpus('clamp/spec.md') }],
        work,
      }),
    ).rejects.toThrow(/invalid unit name/i);

    const memberWork = join(root, 'plan-member-unit');
    await runPlan({
      targets: [{ unit: 'Container#push', impl: corpus('clamp/buggy.ts'), spec: corpus('clamp/spec.md') }],
      work: memberWork,
    });
    expect(existsSync(join(memberWork, 'requests', 'Container#push.adversarial.json'))).toBe(true);
  });

  it('listRequests, runGenerate, and runJudge reject escaping paths in manifest.json', async () => {
    const work = join(root, 'manifest-traversal');
    mkdirSync(join(work, 'requests'), { recursive: true });
    mkdirSync(join(work, 'tests'), { recursive: true });
    writeFileSync(
      join(work, 'manifest.json'),
      JSON.stringify({
        version: MANIFEST_VERSION,
        importSpecifier: '@subject',
        units: [
          {
            unit: 'clamp',
            mode: 'adversarial',
            targetKind: 'unit',
            spec: corpus('clamp/spec.md'),
            impl: corpus('clamp/buggy.ts'),
            requestPath: '../outside.json',
            testPath: 'tests/clamp.adversarial.test.ts',
          },
        ],
      }),
    );

    await expect(listRequests(work)).rejects.toThrow(/escapes root/);
    await expect(runGenerate({ work })).rejects.toThrow(/escapes root/);

    writeFileSync(
      join(work, 'manifest.json'),
      JSON.stringify({
        version: MANIFEST_VERSION,
        importSpecifier: '@subject',
        units: [
          {
            unit: 'clamp',
            mode: 'adversarial',
            targetKind: 'unit',
            spec: corpus('clamp/spec.md'),
            impl: corpus('clamp/buggy.ts'),
            requestPath: 'requests/clamp.adversarial.json',
            testPath: '../../outside.test.ts',
          },
        ],
      }),
    );
    await expect(runJudge({ work, reproduce: 1 })).rejects.toThrow(/escapes root/);
  });

  it('listClassifyRequests, runClassify, and runReport reject escaping responsePath or finding id', async () => {
    const work = join(root, 'classify-traversal');
    mkdirSync(join(work, 'classify', 'requests'), { recursive: true });
    mkdirSync(join(work, 'classify', 'responses'), { recursive: true });

    writeFileSync(
      join(work, 'classify', 'requests', 'clamp.adversarial.0.json'),
      JSON.stringify({
        findingId: 'clamp.adversarial.0',
        unit: 'clamp',
        mode: 'adversarial',
        testName: 't',
        specText: '# spec',
        claims: [],
        facade: 'export declare function clamp(): number;',
        testCode: '',
        reproduction: { failedRuns: 1, totalRuns: 1 },
        specFidelity: { assertedLiterals: [], unsupportedLiterals: [] },
        responsePath: '../../outside-verdict.json',
      }),
    );

    await expect(listClassifyRequests(work)).rejects.toThrow(/escapes root/);
    await expect(
      runClassify(work, {
        classify: async () => ({ status: 'invalid', reason: 'test' }),
      }),
    ).rejects.toThrow(/escapes root/);

    const units: JudgeUnitResult[] = [
      {
        unit: 'clamp',
        mode: 'adversarial',
        impl: corpus('clamp/buggy.ts'),
        testsPresent: true,
        findings: [makeFinding({ id: '../../outside' })],
      },
    ];
    writeFileSync(join(work, 'judge.json'), JSON.stringify({ units }));
    await expect(runReport({ work })).rejects.toThrow(/escapes root/);
  });
});

describe('AUD-013: numeric CLI validation and blockingFindings NaN guard', () => {
  it('blockingFindings and shouldFail reject non-finite or out-of-range gateConfidence', () => {
    const findings = [makeFinding({ confidence: 0.9 })];
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0.1, 1.1]) {
      expect(() => blockingFindings(findings, bad)).toThrow(RangeError);
      expect(() => shouldFail(findings, bad)).toThrow(RangeError);
    }
  });

  it('runJudge rejects invalid reproduce or confidenceCap values', async () => {
    const work = join(root, 'judge-invalid-opts');
    await expect(runJudge({ work, reproduce: 0 })).rejects.toThrow(RangeError);
    await expect(runJudge({ work, reproduce: 1.5 })).rejects.toThrow(RangeError);
    await expect(runJudge({ work, confidenceCap: Number.NaN })).rejects.toThrow(RangeError);
    await expect(runJudge({ work, confidenceCap: 1.5 })).rejects.toThrow(RangeError);
  });

  it('CLI rejects invalid numeric flag values with non-zero exit code', async () => {
    const cases = [
      ['judge', '--reproduce', '0'],
      ['judge', '--reproduce', 'abc'],
      ['judge', '--gate-confidence', 'NaN'],
      ['judge', '--gate-confidence', '1.5'],
      ['judge', '--confidence-cap', '-0.1'],
      ['report', '--gate-confidence', 'not-a-number'],
      ['classify', '--gate-confidence', '2'],
      ['benchmark', '--max-mutants', '0'],
    ];

    for (const args of cases) {
      const res = await runCli(args);
      expect(res.code, `expected non-zero exit for ${args.join(' ')}`).not.toBe(0);
      expect(res.stderr).toMatch(/invalid|must be a finite/i);
    }
  }, 60_000);
});

describe('AUD-017: pipeline work-dir state integrity and idempotent report', () => {
  it('runPlan rejects duplicate (unit, mode) pairs and cleans stale requests/tests', async () => {
    const work = join(root, 'plan-state');
    await runPlan({
      targets: [{ unit: 'clamp', impl: corpus('clamp/buggy.ts'), spec: corpus('clamp/spec.md') }],
      work,
    });
    const staleTest = join(work, 'tests', 'stale.adversarial.test.ts');
    const staleReq = join(work, 'requests', 'stale.adversarial.json');
    writeFileSync(staleTest, 'stale');
    writeFileSync(staleReq, '{}');

    // Duplicate (unit, mode) must fail before touching existing files.
    await expect(
      runPlan({
        targets: [
          { unit: 'clamp', impl: corpus('clamp/buggy.ts'), spec: corpus('clamp/spec.md') },
          { unit: 'clamp', impl: corpus('clamp/buggy.ts'), spec: corpus('clamp/spec.md') },
        ],
        work,
      }),
    ).rejects.toThrow(/duplicate target/i);
    expect(existsSync(staleTest)).toBe(true);

    // A failing plan (e.g. missing spec file) must also leave prior state untouched.
    await expect(
      runPlan({
        targets: [
          { unit: 'clamp', impl: corpus('clamp/buggy.ts'), spec: join(root, 'missing-spec.md') },
        ],
        work,
      }),
    ).rejects.toThrow();
    expect(existsSync(staleTest)).toBe(true);
    expect(existsSync(staleReq)).toBe(true);
    expect(existsSync(join(work, 'requests', 'clamp.adversarial.json'))).toBe(true);

    // Valid re-plan cleans stale testbotpro-named requests/ and tests/ while
    // leaving unrelated user files untouched.
    const userFile = join(work, 'tests', 'my-custom-user-test.ts');
    writeFileSync(userFile, 'keep me');
    await runPlan({
      targets: [{ unit: 'clamp', impl: corpus('clamp/buggy.ts'), spec: corpus('clamp/spec.md') }],
      work,
    });
    expect(existsSync(staleTest)).toBe(false);
    expect(existsSync(staleReq)).toBe(false);
    expect(existsSync(userFile)).toBe(true);
    expect(existsSync(join(work, 'requests', 'clamp.adversarial.json'))).toBe(true);
  });

  it('runReport reads immutable judge.json so fixing a classifier verdict recovers confidence', async () => {
    const work = join(root, 'report-idempotent');
    mkdirSync(join(work, 'classify', 'requests'), { recursive: true });
    mkdirSync(join(work, 'classify', 'responses'), { recursive: true });

    const stage1Units: JudgeUnitResult[] = [
      {
        unit: 'clamp',
        mode: 'adversarial',
        impl: corpus('clamp/buggy.ts'),
        testsPresent: true,
        findings: [makeFinding({ id: 'clamp.adversarial.0', confidence: 1 })],
      },
    ];
    const serialized = JSON.stringify({ units: stage1Units }, null, 2);
    writeFileSync(join(work, 'judge.json'), serialized);
    writeFileSync(join(work, 'findings.json'), serialized);
    writeFileSync(
      join(work, 'classify', 'requests', 'clamp.adversarial.0.json'),
      JSON.stringify({
        findingId: 'clamp.adversarial.0',
        unit: 'clamp',
        mode: 'adversarial',
        testName: 'never exceeds max',
        specText: '# spec',
        claims: [{ id: 'c1', text: 'never exceeds max', kind: 'negative', authority: 2 }],
        facade: 'export declare function clamp(): number;',
        testCode: '',
        reproduction: { failedRuns: 3, totalRuns: 3 },
        specFidelity: { assertedLiterals: [], unsupportedLiterals: [] },
        responsePath: 'classify/responses/clamp.adversarial.0.json',
      }),
    );

    // First report: invalid classifier output caps confidence to 0.75.
    const responseFile = join(work, 'classify', 'responses', 'clamp.adversarial.0.json');
    await writeFile(responseFile, 'not valid json', 'utf8');
    const first = await runReport({ work });
    expect(first.findings[0]!.confidence).toBe(0.75);

    // Second report after fixing response: confidence recovers to 0.95 from judge.json.
    await writeFile(
      responseFile,
      JSON.stringify({
        findingId: 'clamp.adversarial.0',
        classification: 'spec-violation',
        violatedClaimId: 'c1',
        rationale: 'violates upper bound claim',
        confidence: 0.95,
      }),
      'utf8',
    );
    const second = await runReport({ work });
    expect(second.findings[0]!.classification).toBe('spec-violation');
    expect(second.findings[0]!.confidence).toBe(0.95);
  });

  it('recordCatches deduplicates identical findings within a single call', async () => {
    const work = join(root, 'catches-dedup');
    const dup = makeFinding({ confidence: 1 });
    const fresh = await recordCatches(work, [dup, dup]);
    expect(fresh).toHaveLength(1);
    const log = await readCatchLog(work);
    expect(log.catches).toHaveLength(1);
  });

  it('readManifest and readCatchLog validate JSON schema and manifest version', async () => {
    const work = join(root, 'schema-validation');
    mkdirSync(work, { recursive: true });

    writeFileSync(
      join(work, 'manifest.json'),
      JSON.stringify({ version: 1, importSpecifier: '@subject', units: [] }),
    );
    await expect(readManifest(work)).rejects.toThrow(/unsupported manifest version 1/i);

    writeFileSync(join(work, 'manifest.json'), '{bad json');
    await expect(readManifest(work)).rejects.toThrow(/invalid JSON/i);

    writeFileSync(join(work, 'manifest.json'), JSON.stringify({ version: MANIFEST_VERSION }));
    await expect(readManifest(work)).rejects.toThrow(/invalid manifest/i);

    writeFileSync(join(work, 'catches.json'), JSON.stringify({ catches: [{ bad: true }] }));
    await expect(readCatchLog(work)).rejects.toThrow(/invalid catch log/i);
  });
});

describe('AUD-018: extractTestCode outer-fence parsing and single invocation', () => {
  it('preserves triple-backtick fixtures inside raw TypeScript code', () => {
    const raw = [
      "import { parse } from '@subject';",
      'const sample = `',
      '```json',
      '{"a": 1}',
      '```',
      '`;',
      'expect(parse(sample)).toEqual({ a: 1 });',
    ].join('\n');
    expect(extractTestCode(raw, 'ts')).toBe(raw);
    expect(extractTestCode(extractTestCode(raw, 'ts'), 'ts')).toBe(raw);
  });

  it('preserves triple-backtick fixtures inside a fenced TypeScript response', () => {
    const inner = [
      "import { parse } from '@subject';",
      'const sample = `',
      '```',
      'hello',
      '```',
      '`;',
      "expect(parse(sample)).toBe('hello');",
    ].join('\n');
    const fenced = `Here is the test:\n\`\`\`ts\n${inner}\n\`\`\`\nThanks!`;
    expect(extractTestCode(fenced, 'ts')).toBe(inner);
    expect(extractTestCode(extractTestCode(fenced, 'ts'), 'ts')).toBe(inner);
  });

  it('does not absorb a trailing bash block after prose with inline backticks or parens', () => {
    const tsBody = "import { it, expect } from 'vitest';\nit('works', () => expect(1).toBe(1));";
    const response = [
      'Here is the test file:',
      '```ts',
      tsBody,
      '```',
      'Run it with `pnpm vitest` (requires Node 22):',
      '```bash',
      'pnpm vitest',
      '```',
    ].join('\n');
    expect(extractTestCode(response, 'ts')).toBe(tsBody);
  });

  it('does not absorb an untagged trailing output block after a fenced ts block', () => {
    const tsBody = "import { it, expect } from 'vitest';\nit('works', () => expect(1).toBe(1));";
    const response = [
      '```ts',
      tsBody,
      '```',
      'Expected output:',
      '```',
      'PASS 1 passed',
      '```',
    ].join('\n');
    expect(extractTestCode(response, 'ts')).toBe(tsBody);
  });

  it('returns only the first ts block when followed by a second ts block after prose', () => {
    const firstBody = "import { it, expect } from 'vitest';\nit('works', () => expect(1).toBe(1));";
    const response = [
      '```ts',
      firstBody,
      '```',
      '',
      'Optional vitest config:',
      '```ts',
      'export default {};',
      '```',
    ].join('\n');
    expect(extractTestCode(response, 'ts')).toBe(firstBody);
  });

  it('handles a closing fence glued to the end of the last code line', () => {
    const response = "```ts\nimport { it } from 'vitest';\nit('ok', () => {});```";
    expect(extractTestCode(response, 'ts')).toBe("import { it } from 'vitest';\nit('ok', () => {});");
  });

  it('skips a leading non-preferred language block (e.g. html) to pick the ts block', () => {
    const tsBody = "import { it, expect } from 'vitest';\nit('renders', () => expect(true).toBe(true));";
    const response = [
      'Fixture page:',
      '```html',
      '<form><button>Submit</button></form>',
      '```',
      'Now the test:',
      '```ts',
      tsBody,
      '```',
    ].join('\n');
    expect(extractTestCode(response, 'ts')).toBe(tsBody);
  });

  it('skips a leading untagged block to pick a subsequent preferred-language ts block', () => {
    const tsBody = "import { it, expect } from 'vitest';\nit('works', () => expect(1).toBe(1));";
    const response = [
      'Install:',
      '```',
      'npm i -D fast-check',
      '```',
      'Test:',
      '```ts',
      tsBody,
      '```',
    ].join('\n');
    expect(extractTestCode(response, 'ts')).toBe(tsBody);
  });

  it('extracts four-backtick fences and indented fences (up to 3 spaces)', () => {
    const inner = "import { it } from 'vitest';\nconst s = '```\\nhi\\n```';";
    const fourTick = `Here is the test:\n\`\`\`\`ts\n${inner}\n\`\`\`\``;
    expect(extractTestCode(fourTick, 'ts')).toBe(inner);

    const indented = `1. Test file:\n   \`\`\`ts\n   import { it } from 'vitest';\n   \`\`\``;
    expect(extractTestCode(indented, 'ts')).toBe("import { it } from 'vitest';");
  });

  it('excludes a trailing bash block even when the ts body contains a single quoted backtick', () => {
    const tsBody = "import { it, expect } from 'vitest';\nit('backtick', () => expect('`').toBe('`'));";
    const singleTickBody =
      "import { it, expect } from 'vitest';\nit('backtick', () => expect(f('`')).toBe(true));";
    const response = [
      '```ts',
      singleTickBody,
      '```',
      'Run it with:',
      '```bash',
      'pnpm vitest',
      '```',
    ].join('\n');
    expect(extractTestCode(response, 'ts')).toBe(singleTickBody);
    expect(extractTestCode(`\`\`\`ts\n${tsBody}\n\`\`\``, 'ts')).toBe(tsBody);
  });

  it('extracts a fenced ts block preceded by a filename comment line', () => {
    const response = "// tests/x.test.ts\n```ts\nimport { it } from 'vitest';\n```";
    expect(extractTestCode(response, 'ts')).toBe("import { it } from 'vitest';");
  });

  it('extracts a fenced ts block preceded by a markdown bulleted prose list', () => {
    const tsBody = "import { it, expect } from 'vitest';\nit('covers NaN', () => expect(NaN).toBeNaN());";
    const response = [
      'This suite covers:',
      '* covers NaN inputs',
      '* covers boundary values',
      '',
      '```ts',
      tsBody,
      '```',
    ].join('\n');
    expect(extractTestCode(response, 'ts')).toBe(tsBody);
  });

  it('runGenerate writes provider testCode directly without double-extracting', async () => {
    const work = join(root, 'generate-no-double-extract');
    await runPlan({
      targets: [{ unit: 'clamp', impl: corpus('clamp/buggy.ts'), spec: corpus('clamp/spec.md') }],
      work,
    });
    const code = "const md = '```\\nhello\\n```';\nexport const ok = true;";
    const customProvider: TestGenerator = {
      async generate(req) {
        return { mode: req.mode, unit: req.unit, testCode: code };
      },
    };
    await runGenerate({ work }, customProvider);
    const written = await readFile(join(work, 'tests', 'clamp.adversarial.test.ts'), 'utf8');
    expect(written).toBe(code);
  });
});

describe('AUD-025: resolvePackageTarget and --package containment', () => {
  it('resolveNodeModulesPackageDir accepts valid npm names and rejects traversal', () => {
    expect(resolveNodeModulesPackageDir(root, 'lodash')).toBe(join(root, 'node_modules', 'lodash'));
    expect(resolveNodeModulesPackageDir(root, '@scope/pkg')).toBe(
      join(root, 'node_modules', '@scope', 'pkg'),
    );

    for (const bad of ['../evil', '/etc/passwd', '@scope/../../evil', 'a/b/c', '..', '.']) {
      expect(() => resolveNodeModulesPackageDir(root, bad)).toThrow(/invalid npm package name/i);
    }
  });

  it('resolvePackageTarget rejects runtime, types, and barrel paths escaping packageDir', () => {
    const outsideJs = join(root, 'outside.js');
    const outsideDts = join(root, 'outside.d.ts');
    writeFileSync(outsideJs, 'export const leaked = 1;');
    writeFileSync(outsideDts, 'export declare const leaked: number;');

    const badMain = join(root, 'pkg-bad-main');
    mkdirSync(badMain, { recursive: true });
    writeFileSync(join(badMain, 'package.json'), JSON.stringify({ main: '../outside.js' }));
    expect(resolvePackageTarget(badMain)).toBeNull();

    const badTypes = join(root, 'pkg-bad-types');
    mkdirSync(badTypes, { recursive: true });
    writeFileSync(
      join(badTypes, 'package.json'),
      JSON.stringify({ main: './index.js', types: '../outside.d.ts' }),
    );
    writeFileSync(join(badTypes, 'index.js'), 'export const x = 1;');
    const resolvedTypes = resolvePackageTarget(badTypes);
    expect(resolvedTypes?.impl).toBe(join(badTypes, 'index.js'));
    expect(resolvedTypes?.types).toBe(join(badTypes, 'index.js'));

    const badBarrel = join(root, 'pkg-bad-barrel');
    mkdirSync(badBarrel, { recursive: true });
    writeFileSync(
      join(badBarrel, 'package.json'),
      JSON.stringify({ main: './index.js', types: './index.d.ts' }),
    );
    writeFileSync(join(badBarrel, 'index.js'), 'export default {};');
    writeFileSync(
      join(badBarrel, 'index.d.ts'),
      "import * as x from '../outside.js';\nexport default x;\n",
    );
    const resolvedBarrel = resolvePackageTarget(badBarrel);
    expect(resolvedBarrel?.impl).toBe(join(badBarrel, 'index.js'));
    expect(resolvedBarrel?.types).toBe(join(badBarrel, 'index.d.ts'));
  });
});

describe('AUD-030: forward --gate-confidence into runReport and recordCatches', () => {
  it('runReport passes gateConfidence to recordCatches', async () => {
    const work = join(root, 'report-gate-conf');
    mkdirSync(work, { recursive: true });
    const units: JudgeUnitResult[] = [
      {
        unit: 'clamp',
        mode: 'adversarial',
        impl: corpus('clamp/buggy.ts'),
        testsPresent: true,
        findings: [makeFinding({ confidence: 0.85 })],
      },
    ];
    writeFileSync(join(work, 'judge.json'), JSON.stringify({ units }));

    await runReport({ work, gateConfidence: 0.9 });
    expect((await readCatchLog(work)).catches).toHaveLength(0);

    await runReport({ work, gateConfidence: 0.8 });
    expect((await readCatchLog(work)).catches).toHaveLength(1);
  });

  it('CLI report forwards --gate-confidence to runReport and recordCatches', async () => {
    const work = join(root, 'cli-report-gate-conf');
    mkdirSync(work, { recursive: true });
    const units: JudgeUnitResult[] = [
      {
        unit: 'clamp',
        mode: 'adversarial',
        impl: corpus('clamp/buggy.ts'),
        testsPresent: true,
        findings: [makeFinding({ confidence: 0.85 })],
      },
    ];
    writeFileSync(join(work, 'judge.json'), JSON.stringify({ units }));

    const passRun = await runCli(['report', '--work', work, '--gate-confidence', '0.9']);
    expect(passRun.code).toBe(0);
    expect((await readCatchLog(work)).catches).toHaveLength(0);

    const failRun = await runCli(['report', '--work', work, '--gate-confidence', '0.8']);
    expect(failRun.code).toBe(1);
    expect((await readCatchLog(work)).catches).toHaveLength(1);
  }, 60_000);
});
