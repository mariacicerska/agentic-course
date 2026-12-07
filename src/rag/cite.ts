/**
 * Формат цитати й обов'язкова перевірка (крок 05).
 * Кожен процитований id мусить бути серед фрагментів, які реально видали моделі.
 */

export interface CitableChunk {
  readonly id: string;
  readonly docId: string;
  readonly heading: string;
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** [doc-03#0007] doc-03 › Розділ 4 › Подання · символи 1240–2010 */
export function formatCitation(chunk: CitableChunk): string {
  const heading = chunk.heading ? ` › ${chunk.heading}` : '';

  return `[${chunk.id}] ${chunk.docId}${heading} · символи ${chunk.start}–${chunk.end}`;
}

export function extractCitationIds(answer: string): string[] {
  const ids = [
    ...answer.matchAll(/\[([a-z0-9_-]+#\d{4,})\]/gi),
  ].map((match) => match[1]!);

  return [...new Set(ids)];
}

/**
 * Повертає перелік проблем; порожній масив означає «відповідь прийнятна».
 * Строгість: цитата на фрагмент, якого не було серед виданих, — помилка.
 */
export function validateAnswer(
  answer: string,
  served: readonly { id: string }[],
): string[] {
  const problems: string[] = [];
  const cited = extractCitationIds(answer);
  const servedIds = new Set(served.map((chunk) => chunk.id));

  if (cited.length === 0) {
    problems.push(
      'У відповіді немає жодної цитати у форматі [doc-01#0001].',
    );
  }

  for (const id of cited) {
    if (!servedIds.has(id)) {
      problems.push(
        `Цитата [${id}] вказує на фрагмент, якого не давали моделі.`,
      );
    }
  }

  return problems;
}
