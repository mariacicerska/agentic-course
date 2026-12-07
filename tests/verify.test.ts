import { describe, expect, it } from 'vitest';

import {
  checkDiffForSecrets,
  extractJson,
  getCriterionKeywords,
  hasVerifiableEvidence,
  MAX_DIFF_CHARS,
  parseCriteria,
  selectRelevantDiff,
  splitDiffIntoChunks,
} from '../src/verify/core';
import {
  criterionVerdict,
  isBlocked,
  verifyReport,
} from '../src/verify/schema';

const verdict = {
  id: '1',
  verdict: 'pass' as const,
  reason: 'Корпус містить 11 документів.',
  evidence: 'data/python-docs/01-appetite.html',
};

describe('criterionVerdict', () => {
  it('приймає коректний вердикт', () => {
    expect(criterionVerdict.safeParse(verdict).success).toBe(true);
  });

  it('приймає всі три статуси', () => {
    for (const value of ['pass', 'fail', 'unknown'] as const) {
      expect(
        criterionVerdict.safeParse({ ...verdict, verdict: value }).success,
      ).toBe(true);
    }
  });

  it('відхиляє невідомий статус', () => {
    expect(
      criterionVerdict.safeParse({ ...verdict, verdict: 'maybe' }).success,
    ).toBe(false);
  });

  it('відхиляє порожні id та reason', () => {
    expect(
      criterionVerdict.safeParse({ ...verdict, id: '' }).success,
    ).toBe(false);
    expect(
      criterionVerdict.safeParse({ ...verdict, reason: '' }).success,
    ).toBe(false);
  });

  it('відхиляє зайві поля', () => {
    expect(
      criterionVerdict.safeParse({ ...verdict, extra: true }).success,
    ).toBe(false);
  });
});

describe('verifyReport', () => {
  it('приймає звіт з одним вердиктом', () => {
    expect(verifyReport.safeParse({ results: [verdict] }).success).toBe(true);
  });

  it('відхиляє порожній звіт', () => {
    expect(verifyReport.safeParse({ results: [] }).success).toBe(false);
  });
});

describe('isBlocked', () => {
  it('блокує, якщо є хоч один fail', () => {
    expect(
      isBlocked({
        results: [
          verdict,
          { ...verdict, id: '2', verdict: 'fail' },
          { ...verdict, id: '3', verdict: 'unknown' },
        ],
      }),
    ).toBe(true);
  });

  it('не блокує для pass і unknown', () => {
    expect(
      isBlocked({
        results: [
          verdict,
          { ...verdict, id: '2', verdict: 'unknown' },
        ],
      }),
    ).toBe(false);
  });
});

describe('parseCriteria', () => {
  it('розбирає нумерований список після заголовка', () => {
    const markdown = [
      '## 9. Критерії приймання',
      '1. Перший критерій.',
      '2. Другий критерій.',
    ].join('\n');

    expect(parseCriteria(markdown)).toEqual([
      { id: '1', description: 'Перший критерій.' },
      { id: '2', description: 'Другий критерій.' },
    ]);
  });

  it('розбирає таблицю й пропускає службові рядки', () => {
    const markdown = [
      '## 9. Критерії приймання',
      '| # | Критерій |',
      '|---|---|',
      '| A1 | Тест |',
      '| 2 | Інший |',
    ].join('\n');

    expect(parseCriteria(markdown)).toEqual([
      { id: 'A1', description: 'Тест' },
      { id: '2', description: 'Інший' },
    ]);
  });

  it('зупиняється на наступному заголовку', () => {
    const markdown = [
      '## 9. Критерії приймання',
      '1. Перший.',
      '## 10. Обмеження',
      '2. Не має потрапити.',
    ].join('\n');

    expect(parseCriteria(markdown)).toEqual([
      { id: '1', description: 'Перший.' },
    ]);
  });

  it('дедуплікує id, лишаючи останнє входження', () => {
    expect(parseCriteria('1. Перший.\n1. Оновлений.')).toEqual([
      { id: '1', description: 'Оновлений.' },
    ]);
  });
});

describe('checkDiffForSecrets', () => {
  it('забороняє .env і .env.local', () => {
    expect(() =>
      checkDiffForSecrets('diff --git a/.env b/.env\n+SECRET=x'),
    ).toThrow(/\.env/);
    expect(() =>
      checkDiffForSecrets(
        'diff --git a/config/.env.local b/config/.env.local\n+A=1',
      ),
    ).toThrow(/\.env/);
  });

  it('ловить схожий на секрет рядок серед доданих', () => {
    expect(() =>
      checkDiffForSecrets('+API_KEY=abcdefghijklmnopqrstuvwx'),
    ).toThrow(/секрет/);
  });

  it('не чіпає короткі значення, контекст і видалені рядки', () => {
    expect(() =>
      checkDiffForSecrets('+const apiKey = "short";'),
    ).not.toThrow();
    expect(() =>
      checkDiffForSecrets('-API_KEY=abcdefghijklmnopqrstuvwx'),
    ).not.toThrow();
    expect(() =>
      checkDiffForSecrets('+++ b/API_KEY.txt'),
    ).not.toThrow();
  });
});

describe('extractJson', () => {
  it('розбирає чистий JSON', () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
  });

  it('прибирає think-блок і markdown-огорожу', () => {
    expect(
      extractJson('<think>міркую</think>```json\n{"a":1}\n```'),
    ).toEqual({ a: 1 });
  });

  it('вибирає JSON із тексту навколо', () => {
    expect(extractJson('Ось результат: {"a":1} кінець')).toEqual({ a: 1 });
  });

  it('кидає помилку, якщо JSON немає', () => {
    expect(() => extractJson('просто текст')).toThrow(/JSON/);
  });
});

describe('splitDiffIntoChunks', () => {
  it('не ріже коротку секцію', () => {
    const section = 'diff --git a/a.ts b/a.ts\n+рядок';

    expect(splitDiffIntoChunks(section)).toEqual([section]);
  });

  it('ріже довгу секцію на вікна й повторює заголовок', () => {
    const header = 'diff --git a/a.ts b/a.ts';
    const lines = [
      header,
      ...Array.from({ length: 250 }, (_, index) => `+рядок ${index}`),
    ];
    const chunks = splitDiffIntoChunks(lines.join('\n'));

    expect(chunks).toHaveLength(3);

    for (const chunk of chunks) {
      expect(chunk.startsWith(header)).toBe(true);
    }

    expect(chunks[0]!.split('\n')).toHaveLength(101);
  });
});

describe('getCriterionKeywords', () => {
  it('додає аліаси для MCP', () => {
    const keywords = getCriterionKeywords({
      id: '6',
      description:
        'MCP-сервер надає доступ до пошукового інструмента.',
    });

    expect(keywords).toEqual(
      expect.arrayContaining(['mcp', 'server', 'tool', 'search']),
    );
  });

  it('додає аліаси для джерел, відмови й тестів', () => {
    expect(
      getCriterionKeywords({
        id: '4',
        description: 'Відповіді містять посилання на джерела.',
      }),
    ).toEqual(expect.arrayContaining(['source', 'url', 'citation']));

    expect(
      getCriterionKeywords({
        id: '5',
        description:
          'Система вміє відмовлятися від непідтверджених відповідей.',
      }),
    ).toEqual(expect.arrayContaining(['refusal', 'evidence']));

    expect(
      getCriterionKeywords({
        id: '7',
        description:
          'Основні сценарії покриті автоматизованими тестами.',
      }),
    ).toEqual(expect.arrayContaining(['test', 'vitest', 'expect(']));
  });

  it('не повертає дублікатів', () => {
    const keywords = getCriterionKeywords({
      id: '3',
      description: 'Пошук повертає релевантні фрагменти документів.',
    });

    expect(new Set(keywords).size).toBe(keywords.length);
  });
});

describe('selectRelevantDiff', () => {
  const searchSection = [
    'diff --git a/src/search/bm25.ts b/src/search/bm25.ts',
    '@@ -1,2 +1,2 @@',
    '-const old = 1;',
    '+export function searchBm25() { return 1; }',
  ].join('\n');

  const docsSection = [
    'diff --git a/docs/readme.md b/docs/readme.md',
    '@@ -1 +1 @@',
    '-старий текст',
    '+новий текст',
  ].join('\n');

  it('ставить релевантну секцію попереду', () => {
    const selected = selectRelevantDiff(
      { id: '3', description: 'Пошук повертає релевантні фрагменти.' },
      `${docsSection}\n${searchSection}`,
    );

    expect(selected.indexOf('src/search/bm25.ts')).toBeLessThan(
      selected.indexOf('docs/readme.md'),
    );
  });

  it('зберігає workspace evidence окремо від git diff', () => {
    const selected = selectRelevantDiff(
      { id: '1', description: 'Корпус містить щонайменше 10 документів.' },
      `=== WORKSPACE EVIDENCE ===\nCorpus HTML: 11\n\n${searchSection}`,
    );

    expect(selected.startsWith('=== WORKSPACE EVIDENCE ===')).toBe(true);
  });

  it('не перевищує ліміт символів', () => {
    const huge = `diff --git a/docs/huge.md b/docs/huge.md\n+${'x'.repeat(
      MAX_DIFF_CHARS * 2,
    )}`;
    const selected = selectRelevantDiff(
      { id: '7', description: 'Основні сценарії покриті тестами.' },
      huge,
    );

    expect(selected.length).toBeLessThanOrEqual(MAX_DIFF_CHARS);
  });
});

describe('hasVerifiableEvidence', () => {
  const diff = 'export function searchBm25() { return 1; }';

  it('приймає pass із дослівним доказом', () => {
    expect(
      hasVerifiableEvidence(
        {
          id: '3',
          verdict: 'pass',
          reason: 'ok',
          evidence: 'export function searchBm25()',
        },
        diff,
      ),
    ).toBe(true);
  });

  it('відхиляє короткий доказ', () => {
    expect(
      hasVerifiableEvidence(
        {
          id: '3',
          verdict: 'pass',
          reason: 'ok',
          evidence: 'searchBm25',
        },
        diff,
      ),
    ).toBe(false);
  });

  it('відхиляє доказ, якого немає в diff', () => {
    expect(
      hasVerifiableEvidence(
        {
          id: '3',
          verdict: 'fail',
          reason: 'no',
          evidence: 'export function hybridSearch()',
        },
        diff,
      ),
    ).toBe(false);
  });

  it('не застосовує правило до unknown', () => {
    expect(
      hasVerifiableEvidence(
        {
          id: '3',
          verdict: 'unknown',
          reason: 'мало даних',
          evidence: 'коротко',
        },
        diff,
      ),
    ).toBe(true);
  });
});
