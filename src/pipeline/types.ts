import type { GenerationMode } from '../generate/types.js';
import type { Finding } from '../triage/types.js';

export const MANIFEST_VERSION = 2;

/** A unit to test: an implementation file plus the spec that defines its intent. */
export interface TargetInput {
  unit: string;
  impl: string;
  spec: string;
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
  /** Absolute path to the implementation under test. */
  impl: string;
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
