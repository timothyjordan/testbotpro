import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { scoreItem, summarizeMode, type CaseStatus } from '../src/benchmark/score.js';
import { loadCorpus, type UnitCorpusItem } from '../src/benchmark/corpus.js';
import { parseSpecMarkdown } from '../src/spec/load.js';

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

  it('loads every ts-mini corpus item', () => {
    expect(items.map((i) => i.name).sort()).toEqual([
      'capitalize',
      'chunk',
      'clamp',
      'gcd',
      'is-leap-year',
      'is-power-of-two',
      'median',
      'mod',
      'range',
      'slugify',
      'truncate',
      'uniq',
      'word-count',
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

  // Corpus integrity: every unit item must be a well-formed, labeled bug pair so
  // the leaderboard rests on real ground truth. Runs for all units, including any
  // newly added ones, since the corpus is auto-discovered.
  const unitItems = items.filter((i): i is UnitCorpusItem => i.kind === 'unit');

  it.each(unitItems.map((i) => [i.name, i] as const))(
    '%s is a well-formed labeled bug pair',
    async (_name, item) => {
      // Ground-truth metadata is present.
      expect(item.unit.length).toBeGreaterThan(0);
      expect(item.bug.length).toBeGreaterThan(0);

      // The spec parses to at least one claim.
      const bundle = parseSpecMarkdown(item.specText);
      expect(bundle.claims.length).toBeGreaterThan(0);

      // The only thing separating the variants is the planted bug: they must differ.
      const correctSrc = readFileSync(item.correctPath, 'utf8');
      const buggySrc = readFileSync(item.buggyPath, 'utf8');
      expect(buggySrc).not.toBe(correctSrc);

      // The correct source loads and actually exports the named unit as a function.
      const mod = (await import(pathToFileURL(item.correctPath).href)) as Record<string, unknown>;
      expect(typeof mod[item.unit]).toBe('function');
    },
  );
});
