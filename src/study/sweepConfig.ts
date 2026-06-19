/**
 * Pure resolver for the efficacy-study sweep's CLI flags. Kept separate from
 * `study/sweep.mts` so the flag-parsing logic is unit-testable and the sweep
 * can be pointed at different frozen package lists (e.g. the human-authored
 * `packages.json` vs the AI-authored `ai-packages.json`).
 */
export interface SweepConfig {
  /** Path to the frozen package list, relative to the `study/` dir. */
  packagesFile: string;
  /** Results subdirectory under `study/.sweep/`, so runs don't clobber each other. */
  outDir: string;
  /** Max packages to process. */
  pkgLimit: number;
  /** Max exported functions to target per package. */
  exportCap: number;
}

/**
 * Resolve sweep config from an argv tail (the args after the script name).
 *
 * Flags: `--packages <path>` (default `packages.json`), `--out <dir>` (default
 * `results`), `--limit <n>` (default 1000), `--exports <n>` (default 5).
 *
 * A flag that is absent, or present with a missing or non-numeric value (for
 * the numeric flags), falls back to its default. The last occurrence of a
 * repeated flag wins.
 */
export function resolveSweepConfig(argv: string[]): SweepConfig {
  const str = (flag: string, dflt: string): string => {
    const i = argv.lastIndexOf(flag);
    const v = i >= 0 ? argv[i + 1] : undefined;
    return v !== undefined && !v.startsWith('--') ? v : dflt;
  };
  const num = (flag: string, dflt: number): number => {
    const raw = str(flag, '');
    const v = Number(raw);
    return raw !== '' && Number.isFinite(v) ? v : dflt;
  };
  return {
    packagesFile: str('--packages', 'packages.json'),
    outDir: str('--out', 'results'),
    pkgLimit: num('--limit', 1000),
    exportCap: num('--exports', 5),
  };
}
