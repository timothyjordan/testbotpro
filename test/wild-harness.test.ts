import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateFacade } from '../src/sandbox/facade.js';
import { runPlan } from '../src/pipeline/plan.js';
import { readManifest, listRequests } from '../src/pipeline/manifest.js';

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'tbp-wild-'));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('generateFacade reaches packages, not just .ts source', () => {
  it('builds a façade from a .d.ts (already body-free)', () => {
    const p = join(dir, 'math.d.ts');
    writeFileSync(
      p,
      'export declare function add(a: number, b: number): number;\n' +
        'export declare function sub(a: number, b: number): number;\n',
    );
    const facade = generateFacade(p);
    expect(facade).toMatch(/function add\(a: number, b: number\): number/);
    // No implementation body can be present (a .d.ts has none).
    expect(facade).not.toMatch(/\breturn\b|\{[^}]*\+/);
  });

  it('builds a typed façade from a JSDoc-typed .js (allowJs)', () => {
    const p = join(dir, 'dbl.js');
    writeFileSync(
      p,
      '/**\n * Double a number.\n * @param {number} n\n * @returns {number}\n */\n' +
        'export function double(n) { return n * 2 }\n',
    );
    const facade = generateFacade(p);
    expect(facade).toMatch(/double/);
    expect(facade).toMatch(/number/);
    // The runtime body (`return n * 2`) must not leak into the façade.
    expect(facade).not.toMatch(/n \* 2/);
  });

  it('throws on a file with no declarations to expose', () => {
    const p = join(dir, 'empty.js');
    writeFileSync(p, 'Math.max(1, 2);\n'); // a side-effect statement, nothing to declare
    expect(() => generateFacade(p)).toThrow(/Could not generate a façade/);
  });
});

describe('plan decouples the façade type-source from the runtime', () => {
  it('builds the façade from `types` (.d.ts) while the runtime stays `impl` (.js)', async () => {
    const types = join(dir, 'clamp.d.ts');
    const impl = join(dir, 'clamp.js');
    const spec = join(dir, 'clamp.md');
    writeFileSync(types, 'export declare function clamp(value: number, min: number, max: number): number;\n');
    // Runtime carries a body that must never appear in the façade/request.
    writeFileSync(impl, 'export function clamp(value, min, max) { if (value < min) return min; return value }\n');
    writeFileSync(spec, '# clamp\n> clamp a number\n\n## Should\n- return a number within the range\n');

    const work = join(dir, 'work');
    await runPlan({ targets: [{ unit: 'clamp', impl, types, spec }], work, modes: ['adversarial'] });

    const [req] = await listRequests(work);
    const facade = (JSON.parse(readFileSync(req!.requestPath, 'utf8')) as { facade: string }).facade;
    expect(facade).toMatch(/function clamp\(value: number, min: number, max: number\): number/);
    expect(facade).not.toMatch(/value < min/); // no runtime body leaked

    const manifest = await readManifest(work);
    expect(manifest.units[0]!.impl).toBe(impl); // judge still runs the .js runtime
  });
});
