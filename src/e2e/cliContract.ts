/**
 * CLI target description and contract. This is the e2e-cli analog of the unit
 * façade and the HTTP contract: the OBSERVABLE surface of a published CLI (what
 * it does, its documented flags, its exit/output behavior) authored as data
 * from `--help` / README / declared flags. The adversary sees this contract at
 * generation time; it never sees the CLI's source. The black-box barrier holds
 * exactly as it does for unit façades and HTTP contracts.
 */

/** The spec-derived, observable behavior of the CLI. Never includes source. */
export interface CliContract {
  /** What the CLI does, in one or two lines (from --help / README). */
  summary: string;
  /** Documented usage: commands, flags, exit-code meanings. Spec-derived. */
  usage?: string[];
}

/** How a CLI is described to `plan` and driven by `judge`. */
export interface CLITargetSpec {
  /**
   * argv to launch the CLI: `[executable, ...baseArgs]`, no shell. e.g.
   * `['node', 'dist/cli.js']` or `['./bin/tool']`. Path-like entries are
   * resolved against `appDir` so the binary runs from any working directory.
   */
  bin: string[];
  /** Absolute path the CLI belongs to: used to resolve `bin` and as context. */
  appDir: string;
  /** Optional explicit environment variables passed to the target CLI process. */
  env?: Record<string, string>;
  contract: CliContract;
}

/**
 * Render the contract as the text block the adversary sees at generation time
 * (the CLI façade). What the CLI does and its documented surface, never the
 * source and never the observed behavior.
 */
export function renderCliContract(target: CLITargetSpec): string {
  const c = target.contract;
  const lines: string[] = [];
  lines.push('Drive the CLI only through the `@cli` helper: `cli.run(args)` spawns it and');
  lines.push('resolves `{ code, stdout, stderr }`; `cli.tempDir()` gives a fresh dir for file effects.');
  lines.push('');
  lines.push('What the CLI does:');
  lines.push(c.summary);
  if (c.usage?.length) {
    lines.push('');
    lines.push('Documented usage (spec-derived):');
    for (const u of c.usage) lines.push(`- ${u}`);
  }
  return lines.join('\n');
}
