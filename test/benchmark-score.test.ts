import { describe, expect, it } from 'vitest';
import { scoreItem, summarizeMode, type CaseStatus } from '../src/benchmark/score.js';
import { loadCorpus } from '../src/benchmark/corpus.js';

describe('scoreItem', () => {
  it('counts a test that fails on buggy and passes on correct as bug-catching', () => {
    const cases: CaseStatus[] = [
      { name: 'in range', buggy: 'passed', correct: 'passed' },
      { name: 'above max', buggy: 'failed', correct: 'passed' }, // the bug-catching test
    ];
    const s = scoreItem('clamp', 'adversarial', cases);
    expect(s.bugCaught).toBe(true);
    expect(s.bugCatchingTests).toEqual(['above max']);
    expect(s.specFidelity).toBe(1); // both pass on correct
  });

  it('does NOT credit a test that fails on both (implementation-encoding noise)', () => {
    const cases: CaseStatus[] = [{ name: 'wrong', buggy: 'failed', correct: 'failed' }];
    const s = scoreItem('x', 'adversarial', cases);
    expect(s.bugCaught).toBe(false);
    expect(s.specFidelity).toBe(0); // fails on correct -> encodes impl
  });

  it('captures the baseline pathology: passes on buggy, fails on correct', () => {
    const cases: CaseStatus[] = [
      { name: 'keep-passing', buggy: 'passed', correct: 'failed' },
      { name: 'ok', buggy: 'passed', correct: 'passed' },
    ];
    const s = scoreItem('clamp', 'baseline', cases);
    expect(s.bugCaught).toBe(false); // never fails on buggy -> never catches the bug
    expect(s.specFidelity).toBe(0.5); // half its tests fail on correct code
  });
});

describe('summarizeMode', () => {
  it('aggregates bug-catch rate and mean spec-fidelity', () => {
    const scores = [
      scoreItem('a', 'adversarial', [{ name: 't', buggy: 'failed', correct: 'passed' }]),
      scoreItem('b', 'adversarial', [{ name: 't', buggy: 'passed', correct: 'passed' }]),
    ];
    const sum = summarizeMode('adversarial', scores);
    expect(sum.items).toBe(2);
    expect(sum.bugsCaught).toBe(1);
    expect(sum.bugCatchRate).toBe(0.5);
    expect(sum.meanSpecFidelity).toBe(1);
  });
});

describe('loadCorpus(ts-mini)', () => {
  const items = loadCorpus('ts-mini');

  it('loads all five corpus items', () => {
    expect(items.map((i) => i.name).sort()).toEqual([
      'chunk',
      'clamp',
      'is-leap-year',
      'median',
      'slugify',
    ]);
  });

  it('exposes the unit, spec text, and both implementation paths', () => {
    const clamp = items.find((i) => i.name === 'clamp')!;
    expect(clamp.unit).toBe('clamp');
    expect(clamp.kind).toBe('unit');
    expect(clamp.specText).toMatch(/inclusive range/);
    if (clamp.kind === 'unit') {
      expect(clamp.buggyPath).toMatch(/clamp\/buggy\.ts$/);
      expect(clamp.correctPath).toMatch(/clamp\/correct\.ts$/);
    }
  });
});
