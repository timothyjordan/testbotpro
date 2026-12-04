import { describe, expect, it } from 'vitest';
import {
  capFindingsConfidence,
  getCapabilities,
  listHarnesses,
} from '../src/harness/capabilities.js';

describe('getCapabilities', () => {
  it('reports a structural barrier for claude-code (no cap)', () => {
    const c = getCapabilities('claude-code');
    expect(c.cleanSubagent).toBe(true);
    expect(c.fileDeny).toBe(true);
    expect(c.confidenceCap).toBe(1);
  });

  it('treats cursor as advisory with a confidence cap', () => {
    const c = getCapabilities('cursor');
    expect(c.cleanSubagent).toBe(false);
    expect(c.confidenceCap).toBeLessThan(1);
  });

  it('falls back to the conservative unknown profile for an unrecognized harness', () => {
    const c = getCapabilities('totally-made-up');
    expect(c.cleanSubagent).toBe(false);
    expect(c.fileDeny).toBe(false);
    expect(c.confidenceCap).toBeLessThan(0.7);
  });

  it('reports clean-subagent isolation at full confidence for antigravity (without fileDeny)', () => {
    const c = getCapabilities('antigravity');
    expect(c.cleanSubagent).toBe(true);
    expect(c.fileDeny).toBe(false);
    expect(c.confidenceCap).toBe(1);
  });

  it('reads TESTBOTPRO_HARNESS when no harness id is passed', () => {
    const prev = process.env.TESTBOTPRO_HARNESS;
    process.env.TESTBOTPRO_HARNESS = 'antigravity';
    try {
      const c = getCapabilities();
      expect(c.cleanSubagent).toBe(true);
      expect(c.fileDeny).toBe(false);
      expect(c.confidenceCap).toBe(1);
    } finally {
      if (prev === undefined) delete process.env.TESTBOTPRO_HARNESS;
      else process.env.TESTBOTPRO_HARNESS = prev;
    }
  });

  it('lists the known harnesses', () => {
    expect(listHarnesses()).toEqual(
      expect.arrayContaining(['claude-code', 'antigravity', 'codex', 'cursor', 'unknown']),
    );
  });
});

describe('capFindingsConfidence', () => {
  it('caps findings above the ceiling and leaves the rest', () => {
    const capped = capFindingsConfidence([{ confidence: 1 }, { confidence: 0.3 }], 0.5);
    expect(capped.map((f) => f.confidence)).toEqual([0.5, 0.3]);
  });

  it('is a no-op when the cap is 1', () => {
    const input = [{ confidence: 0.9 }];
    expect(capFindingsConfidence(input, 1)).toBe(input);
  });
});
