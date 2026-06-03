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

  it('lists the known harnesses', () => {
    expect(listHarnesses()).toEqual(
      expect.arrayContaining(['claude-code', 'codex', 'cursor', 'unknown']),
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
