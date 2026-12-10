import type { CLITargetSpec } from '../e2e/cliContract.js';
import type { E2ETargetSpec } from '../e2e/contract.js';
import type { GenerationMode } from '../generate/types.js';
import type { Finding } from '../triage/types.js';

export const MANIFEST_VERSION = 2;

/** What kind of subject a target describes. Absent = 'unit' (the default). */
export type TargetKind = 'unit' | 'e2e-http' | 'e2e-cli';

/** A unit to test: an implementation file plus the spec that defines its intent. */
export interface UnitTargetInput {
  kind?: 'unit';
  unit: string;
  /** Runtime entry that `@subject` aliases to at judge time (.ts / .js). */
  impl: string;
  /**
   * Optional file the FAÇADE is built from (a `.d.ts` or typed source). Defaults
   * to `impl`. Lets a package's types (e.g. `index.d.ts`) drive generation while
   * the runtime stays a separate `.js` entry, so split `.js`+`.d.ts` packages work.
   */
  types?: string;
  /** Optional explicit language adapter id (e.g. 'typescript'). Auto-detected from file extension when omitted. */
  language?: string;
  /** Optional explicit environment variables passed to the sandboxed unit test runner. */
  env?: Record<string, string>;
  spec: string;
}

/** A running app to test end-to-end: an app spec plus the spec of its intent. */
export interface E2ETargetInput {
  kind: 'e2e-http';
  unit: string;
  app: E2ETargetSpec;
  spec: string;
}

/** A published CLI to test end-to-end: a CLI spec plus the spec of its intent. */
export interface CLITargetInput {
  kind: 'e2e-cli';
  unit: string;
  cli: CLITargetSpec;
  spec: string;
}

export type TargetInput = UnitTargetInput | E2ETargetInput | CLITargetInput;

export function isE2ETarget(t: TargetInput): t is E2ETargetInput {
  return t.kind === 'e2e-http';
}

export function isCliTarget(t: TargetInput): t is CLITargetInput {
  return t.kind === 'e2e-cli';
}

/** Written by `plan` for each unit — everything a generator/subagent needs, no impl body. */
export interface GenerationRequestFile {
  unit: string;
  mode: GenerationMode;
  /** Language adapter id for unit/property targets (defaults to 'typescript' when absent). */
  language?: string;
  specText: string;
  facade: string;
  importSpecifier: string;
}

/** One entry per (unit, mode) pair — a work dir can carry several modes per unit. */
export interface UnitEntry {
  unit: string;
  mode: GenerationMode;
  targetKind: TargetKind;
  /** Language adapter id for unit/property targets (defaults to 'typescript' when absent). */
  language?: string;
  /** Per-unit import specifier (e.g. '@subject', '@target', '@cli', or custom adapter specifier). */
  importSpecifier?: string;
  /** Absolute path to the implementation under test (unit targets only). */
  impl?: string;
  /** Optional explicit environment variables for unit test execution. */
  env?: Record<string, string>;
  /** The running-app spec to boot (e2e-http targets only). */
  app?: E2ETargetSpec;
  /** The CLI spec to drive (e2e-cli targets only). */
  cli?: CLITargetSpec;
  /** Absolute path to the spec. */
  spec: string;
  /** Path (relative to the work dir) of the generation request. */
  requestPath: string;
  /** Path (relative to the work dir) where the test file goes. */
  testPath: string;
}

export interface Manifest {
  version: number;
  importSpecifier: string;
  units: UnitEntry[];
}

export interface JudgeUnitResult {
  unit: string;
  mode: GenerationMode;
  impl: string;
  findings: Finding[];
  /** False if no test file was produced for this unit. */
  testsPresent: boolean;
}

export interface JudgeResult {
  units: JudgeUnitResult[];
  /** All findings flattened across units. */
  findings: Finding[];
}
