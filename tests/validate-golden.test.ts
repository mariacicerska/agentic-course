
import { describe, expect, it } from 'vitest';
import { validateGolden } from '../scripts/validate-golden';

const valid = {
  id: 'q-01',
  query: 'Що таке список?',
  expected: ['Змінювана структура даних'],
  must_cite: ['doc-05'],
  tags: ['easy'],
};

describe('validateGolden', () => {
  it('приймає коректний запит', () => {
    expect(validateGolden(JSON.stringify(valid))).toEqual(
      expect.arrayContaining([
        expect.stringContaining('мінімум 20'),
      ]),
    );
  });

  it('виявляє повторні ID', () => {
    const text = `${JSON.stringify(valid)}\n${JSON.stringify(valid)}`;
    expect(validateGolden(text).join(' ')).toContain('повторний ID');
  });

  it('перевіряє поріг набору', () => {
    expect(validateGolden(JSON.stringify(valid)).join(' ')).toContain(
      'мінімум 20',
    );
  });

  it('вимагає порожній must_cite для unanswerable', () => {
    const entry = {
      ...valid,
      tags: ['unanswerable'],
      must_cite: ['doc-05'],
    };

    expect(validateGolden(JSON.stringify(entry)).join(' ')).toContain(
      'unanswerable',
    );
  });
});
