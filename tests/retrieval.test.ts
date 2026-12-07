import { describe, expect, it } from 'vitest';

import { buildBm25, searchBm25, tokenize } from '../src/rag/bm25';
import { validateAnswer } from '../src/rag/cite';
import { fakeEmbedder } from '../src/rag/embed';
import { createIndex } from '../src/rag/indexer';
import { rrf } from '../src/rag/rrf';
import { search, shouldRefuse } from '../src/rag/search';

describe('rrf', () => {
  it('той самий розбір, що в методичці', () => {
    const fused = rrf([['A', 'B', 'C'], ['C', 'A', 'D']]);

    expect(fused.map((result) => result.id)).toEqual([
      'A',
      'C',
      'B',
      'D',
    ]);
    expect(fused[0]!.score).toBeCloseTo(1 / 61 + 1 / 62, 10);
    expect(fused[0]!.score).toBeGreaterThan(fused[1]!.score);
  });

  it('ранги рахуються з одиниці', () => {
    expect(rrf([['A']])[0]!.score).toBeCloseTo(1 / 61, 10);
  });

  it('відсутній у списку документ не додає нічого', () => {
    expect(
      rrf([['A', 'B'], ['A']]).find((result) => result.id === 'B')!.score,
    ).toBeCloseTo(1 / 62, 10);
  });

  it('відхиляє некоректне k', () => {
    expect(() => rrf([['A']], 0)).toThrow();
  });
});

describe('bm25', () => {
  const docs = [
    {
      id: 'c-1',
      text: 'Помилка E-418 означає, що формат заявки не підтримується.',
    },
    {
      id: 'c-2',
      text: 'Відмова у реєстрації оскаржується протягом тридцяти днів.',
    },
    { id: 'c-3', text: 'Заявка подається через особистий кабінет.' },
  ];
  const index = buildBm25(docs);

  it('бачить кирилицю', () => {
    expect(tokenize('Помилка E-418')).toEqual(['помилка', '418']);
  });

  it('знаходить рідкісний точний рядок', () => {
    expect(searchBm25(index, 'E-418')[0]!.id).toBe('c-1');
  });

  it('нічого не повертає, коли спільних слів немає', () => {
    expect(
      searchBm25(index, 'куди звертатися після відхилення'),
    ).toEqual([]);
  });

  it('відхиляє некоректні параметри', () => {
    expect(() =>
      buildBm25(docs, { k1: -1, b: 0.75 }),
    ).toThrow();
  });
});

describe('validateAnswer', () => {
  const served = [{ id: 'doc-03#0004' }];

  it('ловить відповідь без цитати', () => {
    expect(validateAnswer('Тридцять днів.', served).join(' ')).toContain(
      'немає жодної цитати',
    );
  });

  it('ловить цитату на невидане', () => {
    expect(
      validateAnswer('Тридцять днів [doc-99#0001].', served).join(' '),
    ).toContain('не давали');
  });

  it('приймає цитату на видане', () => {
    expect(
      validateAnswer('Тридцять днів [doc-03#0004].', served),
    ).toEqual([]);
  });
});

describe('shouldRefuse', () => {
  it('відмовляє при низькому косинусі', () => {
    expect(shouldRefuse(0.2, true).refuse).toBe(true);
  });

  it('не відмовляє при високому косинусі навіть без слів', () => {
    expect(shouldRefuse(0.9, false).refuse).toBe(false);
  });

  it('не відмовляє при високому косинусі зі словами', () => {
    expect(shouldRefuse(0.9, true).refuse).toBe(false);
  });
});

describe('гібридний пошук на мінікорпусі', () => {
  const documents = [
    {
      id: 'doc-01',
      path: 'corpus/doc-01.md',
      text: '# Помилки\n\nПомилка E-418 означає, що формат заявки не підтримується.',
    },
    {
      id: 'doc-02',
      path: 'corpus/doc-02.md',
      text: '# Реєстрація\n\nВідмова у реєстрації оскаржується протягом тридцяти днів.',
    },
    {
      id: 'doc-03',
      path: 'corpus/doc-03.md',
      text: '# Кабінет\n\nЗаявка подається через особистий кабінет.',
    },
  ];

  it('знаходить рідкісний точний рядок і віддає джерело', async () => {
    const embedder = fakeEmbedder(64);
    const index = await createIndex(documents, embedder);
    const outcome = await search('E-418', 5, { index, embedder });

    expect(outcome.hasKeywordMatch).toBe(true);
    expect(outcome.hits[0]?.docId).toBe('doc-01');
    expect(outcome.hits[0]?.chunkId).toMatch(/^doc-01#\d{4}$/);
  });

  it('не має BM25-результатів для переказу без спільних слів', async () => {
    const embedder = fakeEmbedder(64);
    const index = await createIndex(documents, embedder);
    const outcome = await search('куди звертатися після відхилення', 5, {
      index,
      embedder,
    });

    expect(outcome.keyword).toEqual([]);
    expect(outcome.hasKeywordMatch).toBe(false);
  });
});
