/*
 * Efficacy-study sweep (TJ-808). Study tooling, NOT part of the published CLI.
 * Run: `pnpm exec tsx study/sweep.mts [--packages FILE] [--out DIR] [--limit N] [--exports N]`
 *
 * `--packages` selects the frozen list (default packages.json; the AI-authored
 * track uses ai-packages.json), and `--out` selects the results subdir so runs
 * do not clobber each other.
 *
 * For each package in the selected list: install it in isolation, resolve its
 * runtime + types, auto-discover exported functions, scaffold a draft spec per
 * function (property-first, docs authority), run the pipeline keyed, and
 * aggregate every finding into a single triage queue under study/.sweep/results/.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDotenv } from '../src/env.js';
import { resolveProvider, resolveCompleter } from '../src/generate/providers/resolve.js';
import { ProviderClassifier } from '../src/classify/provider.js';
import { resolvePackageTarget } from '../src/pipeline/resolvePackage.js';
import { runPipeline } from '../src/pipeline/run.js';
import { generateFacade } from '../src/sandbox/facade.js';
import { extractSignatures } from '../src/spec/extract.js';
import { scaffoldSpec } from '../src/spec/scaffold.js';
import { aggregateFindings, type PackageFindings } from '../src/study/aggregate.js';
import { resolveSweepConfig } from '../src/study/sweepConfig.js';
import type { TargetInput } from '../src/pipeline/types.js';

const here = dirname(fileURLToPath(import.meta.url));
const SWEEP = join(here, '.sweep');

const cfg = resolveSweepConfig(process.argv.slice(2));
const RESULTS = join(SWEEP, cfg.outDir);
const PKG_LIMIT = cfg.pkgLimit;
const EXPORT_CAP = cfg.exportCap;

interface PkgSpec {
  name: string;
  version: string;
}

function sh(cmd: string, args: string[], cwd: string): void {
  execFileSync(cmd, args, { cwd, stdio: 'ignore' });
}

async function main(): Promise<void> {
  loadDotenv(resolve(here, '..'));

  const packages = JSON.parse(readFileSync(join(here, cfg.packagesFile), 'utf8')) as PkgSpec[];
  console.log(`Sweep config: packages=${cfg.packagesFile} out=${cfg.outDir} limit=${PKG_LIMIT} exports=${EXPORT_CAP} (${packages.length} package(s))`);
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY not set (the sweep is keyed)');
  rmSync(RESULTS, { recursive: true, force: true });
  mkdirSync(RESULTS, { recursive: true });

  const provider = resolveProvider();
  const classifier = new ProviderClassifier(resolveCompleter());
  const perPackage: PackageFindings[] = [];
  const skipped: Array<{ name: string; reason: string }> = [];

  for (const pkg of packages.slice(0, PKG_LIMIT)) {
    const dir = join(SWEEP, pkg.name.replace(/\//g, '__'));
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'sweep-host', private: true }));
      console.log(`[${pkg.name}@${pkg.version}] installing...`);
      sh('npm', ['install', `${pkg.name}@${pkg.version}`, '--no-audit', '--no-fund', '--ignore-scripts'], dir);

      const pkgRoot = join(dir, 'node_modules', pkg.name);
      const resolved = resolvePackageTarget(pkgRoot);
      if (!resolved) {
        skipped.push({ name: pkg.name, reason: 'no resolvable types/.d.ts' });
        console.log(`  skipped: no .d.ts`);
        continue;
      }

      const facade = generateFacade(resolved.types);
      const units = extractSignatures(facade)
        .filter((s) => s.params.length > 0)
        .slice(0, EXPORT_CAP)
        .map((s) => s.name);
      if (units.length === 0) {
        skipped.push({ name: pkg.name, reason: 'no exported functions' });
        continue;
      }

      const specDir = join(dir, 'specs');
      mkdirSync(specDir, { recursive: true });
      const targets: TargetInput[] = [];
      for (const unit of units) {
        try {
          const { markdown } = scaffoldSpec({ implPath: resolved.types, unit });
          const specPath = join(specDir, `${unit}.md`);
          writeFileSync(specPath, markdown);
          targets.push({ unit, impl: resolved.impl, types: resolved.types, spec: specPath });
        } catch (e) {
          console.log(`  ${unit}: scaffold failed (${(e as Error).message.slice(0, 60)})`);
        }
      }
      if (targets.length === 0) {
        skipped.push({ name: pkg.name, reason: 'no scaffoldable units' });
        continue;
      }

      console.log(`  running ${targets.length} unit(s): ${targets.map((t) => t.unit).join(', ')}`);
      const result = await runPipeline(
        { targets, work: join(dir, 'work'), modes: ['adversarial', 'property'], reproduce: 3 },
        provider,
        classifier,
      );
      perPackage.push({ package: `${pkg.name}@${pkg.version}`, findings: result.findings });
      console.log(`  ${result.findings.length} finding(s)`);
    } catch (e) {
      skipped.push({ name: pkg.name, reason: `error: ${(e as Error).message.slice(0, 80)}` });
      console.log(`  error: ${(e as Error).message.slice(0, 100)}`);
    }
  }

  const { findings, markdown } = aggregateFindings(perPackage);
  writeFileSync(join(RESULTS, 'queue.md'), markdown);
  writeFileSync(
    join(RESULTS, 'findings.json'),
    JSON.stringify({ findings, skipped, packagesRun: perPackage.map((p) => p.package) }, null, 2),
  );
  console.log(`\nSweep done. ${findings.length} findings across ${perPackage.length} package(s).`);
  console.log(`Skipped ${skipped.length}: ${skipped.map((s) => s.name).join(', ')}`);
  console.log(`Queue: ${join(RESULTS, 'queue.md')}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
