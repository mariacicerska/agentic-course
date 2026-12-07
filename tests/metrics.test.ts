import { describe, expect, it } from 'vitest';

import {
  docsAtK,
  mean,
  ndcgAtK,
  proportionCI95,
  recallAtK,
  reciprocalRank,
  transitions,
  type Hit,
} from '../src/metrics';

const hits: Hit[] = [
  { docId: 'doc-01', chunkId: 'doc-01#0001' },
  { docId: 'doc-02', chunkId: 'doc-02#0001' },
  { docId: 'doc-01', chunkId: 'doc-01#0002' },
  { docId: 'doc-03', chunkId: 'doc-03#0001' },
];

describe('docsAtK', () => {
  it('бере перші k фрагментів без повторів документів', () => {
    expect(docsAtK(hits, 3)).toEqual(['doc-01', 'doc-02']);
    expect(docsAtK(hits, 4)).toEqual(['doc-01', 'doc-02', 'doc-03']);
  });

  it('k більше за довжину не ламає', () => {
    expect(docsAtK(hits, 99)).toHaveLength(3);
  });
});

describe('recallAtK', () => {
  it('рахує частку знайдених must_cite', () => {
    expect(recallAtK(hits, ['doc-01', 'doc-03'], 4)).toBe(1);
    expect(recallAtK(hits, ['doc-01', 'doc-09'], 4)).toBe(0.5);
    expect(recallAtK(hits, ['doc-03'], 2)).toBe(0);
  });

  it('кидає RangeError для порожнього must_cite', () => {
    expect(() => recallAtK(hits, [], 4)).toThrow(RangeError);
  });
});

describe('reciprocalRank', () => {
  it('перше влучання на першому місці дає 1', () => {
    expect(reciprocalRank(hits, ['doc-01'], 4)).toBe(1);
  });

  it('друге місце дає 1/2', () => {
    expect(reciprocalRank(hits, ['doc-02'], 4)).toBe(1 / 2);
  });

  it('немає влучання в топ-k — 0', () => {
    expect(reciprocalRank(hits, ['doc-03'], 2)).toBe(0);
    expect(reciprocalRank(hits, ['doc-09'], 4)).toBe(0);
  });

  it('кидає RangeError для порожнього must_cite', () => {
    expect(() => reciprocalRank(hits, [], 4)).toThrow(RangeError);
  });
});

describe('mean', () => {
  it('рахує середнє', () => {
    expect(mean([1, 2, 3])).toBe(2);
  });

  it('кидає RangeError для порожнього переліку', () => {
    expect(() => mean([])).toThrow(RangeError);
  });
});

describe('ndcgAtK', () => {
  it('ідеальне ранжування дає 1', () => {
    const gains = { 'doc-01': 2, 'doc-02': 1 };
    expect(ndcgAtK(hits, gains, 2)).toBe(1);
  });

  it('нульові оцінки дають 0', () => {
    expect(ndcgAtK(hits, {}, 4)).toBe(0);
  });

  it('гірше за ідеал дає менше 1', () => {
    const gains = { 'doc-01': 0, 'doc-02': 2 };
    expect(ndcgAtK(hits, gains, 2)).toBeLessThan(1);
  });
});

describe('proportionCI95', () => {
  it('рахує частку й межі', () => {
    const result = proportionCI95(5, 10);
    expect(result.p).toBe(0.5);
    expect(result.halfWidth).toBeCloseTo(0.31, 2);
    expect(result.lo).toBeCloseTo(0.19, 2);
    expect(result.hi).toBeCloseTo(0.81, 2);
  });

  it('не виходить за 0..1 на краях', () => {
    const result = proportionCI95(10, 10);
    expect(result.p).toBe(1);
    expect(result.halfWidth).toBe(0);
    expect(result.hi).toBe(1);
  });

  it('відхиляє некоректні аргументи', () => {
    expect(() => proportionCI95(0, 0)).toThrow(RangeError);
    expect(() => proportionCI95(2, 1)).toThrow(RangeError);
  });
});

describe('transitions', () => {
  it('групує переходи й сортує за кількістю', () => {
    const before = {
      'q-1': 'wrong',
      'q-2': 'wrong',
      'q-3': 'partial',
    } as const;
    const after = {
      'q-1': 'correct',
      'q-2': 'correct',
      'q-3': 'correct',
    } as const;

    expect(transitions(before, after)).toEqual([
      { from: 'wrong', to: 'correct', ids: ['q-1', 'q-2'] },
      { from: 'partial', to: 'correct', ids: ['q-3'] },
    ]);
  });

  it('ігнорує запити без однієї з оцінок', () => {
    expect(
      transitions({ 'q-1': 'wrong' }, { 'q-2': 'correct' }),
    ).toEqual([]);
  });
});
