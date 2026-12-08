import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll } from 'vitest';
import { typescriptAdapter } from '../src/languages/typescript.js';
import {
  runLanguageAdapterContractTests,
  type LanguageAdapterContractFixture,
} from './helpers/languageAdapterContract.js';

const BODY_SENTINEL = 'SECRET_IMPL_SENTINEL_94821';
let tempDir = '';
let fixture: LanguageAdapterContractFixture;

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'tbp-ts-adapter-'));
  const implPath = join(tempDir, 'add.ts');
  writeFileSync(
    implPath,
    `/** Add two numbers. */\nexport function add(a: number, b: number): number {\n  const note = ${JSON.stringify(BODY_SENTINEL)};\n  void note;\n  return a + b;\n}\n`,
    'utf8',
  );
  fixture = {
    implPath,
    unitName: 'add',
    bodySentinel: BODY_SENTINEL,
    passingTestCode: `import { describe, it, expect } from 'vitest';
import { add } from '@subject';
describe('add', () => {
  it('adds positive numbers', () => { expect(add(2, 3)).toBe(5); });
  it('handles zero', () => { expect(add(0, 7)).toBe(7); });
});
`,
    expectedBlockNames: ['adds positive numbers', 'handles zero'],
    failingTestCode: `import { describe, it, expect } from 'vitest';
import { add } from '@subject';
describe('add', () => {
  it('fails an incorrect expectation', () => { expect(add(2, 2)).toBe(5); });
});
`,
    barrierBypassTestCode: `import { describe, it, expect } from 'vitest';
import { add } from ${JSON.stringify(implPath)};
describe('add', () => {
  it('bypasses @subject', () => { expect(add(1, 1)).toBe(2); });
});
`,
  };
});

afterAll(() => {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
});

runLanguageAdapterContractTests(
  'typescript',
  () => typescriptAdapter,
  () => fixture,
);
