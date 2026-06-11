import type { E2ETargetSpec } from '../e2e/contract.js';
import type { GenerationMode } from '../generate/types.js';
import type { Finding } from '../triage/types.js';

export const MANIFEST_VERSION = 2;

/** What kind of subject a target describes. Absent = 'unit' (the default). */
export type TargetKind = 'unit' | 'e2e-http';

/** A unit to test: an implementation file plus the spec that defines its intent. */
export interface UnitTargetInput {
  kind?: 'unit';
  unit: string;
  impl: string;
  spec: string;
}

/** A running app to test end-to-end: an app spec plus the spec of its intent. */
export interface E2ETargetInput {
  kind: 'e2e-http';
  unit: string;
  app: E2ETargetSpec;
  spec: string;
}

export type TargetInput = UnitTargetInput | E2ETargetInput;

export function isE2ETarget(t: TargetInput): t is E2ETargetInput {
  return t.kind === 'e2e-http';
}

/** Written by `plan` for each unit — everything a generator/subagent needs, no impl body. */
export interface GenerationRequestFile {
  unit: string;
  mode: GenerationMode;
  specText: string;
  facade: string;
  importSpecifier: string;
}

/** One entry per (unit, mode) pair — a work dir can carry several modes per unit. */
export interface UnitEntry {
  unit: string;
  mode: GenerationMode;
  targetKind: TargetKind;
  /** Absolute path to the implementation under test (unit targets only). */
  impl?: string;
  /** The running-app spec to boot (e2e targets only). */
  app?: E2ETargetSpec;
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
