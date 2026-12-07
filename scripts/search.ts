/**
 * Гібридний пошук із поясненням (крок 05).
 *
 *   npx tsx scripts/search.ts "код помилки E-418" --explain
 *   npx tsx scripts/search.ts "куди звертатися після відхилення" --k 5
 */

import { answerWithContext } from '../src/rag/answer';
import { formatCitation } from '../src/rag/cite';
import { DEFAULT_K, search } from '../src/rag/search';

function argumentValue(name: string): string | null {
  const index = process.argv.indexOf(name);

  if (index === -1) {
    return null;
  }

  return process.argv[index + 1] ?? null;
}

function queryFromArgs(): string {
  const skip = new Set<number>();

  for (const flag of ['--k', '--top']) {
    const index = process.argv.indexOf(flag);

    if (index >= 0) {
      skip.add(index);
      skip.add(index + 1);
    }
  }

  return process.argv
    .slice(2)
    .filter((arg, index) => {
      const absolute = index + 2;

      return !arg.startsWith('--') && !skip.has(absolute);
    })
    .join(' ')
    .trim();
}

function column(
  title: string,
  rows: readonly string[],
  width: number,
): string[] {
  return [
    title.padEnd(width),
    ...rows.map((row) => row.padEnd(width)),
  ];
}

async function main(): Promise<void> {
  const query = queryFromArgs();

  if (!query) {
    throw new Error('Вкажіть запит: npx tsx scripts/search.ts "<запит>"');
  }

  const k = Number(argumentValue('--k') ?? DEFAULT_K);
  const top = Number(argumentValue('--top') ?? 10);

  if (!Number.isInteger(k) || k <= 0) {
    throw new Error('--k має бути додатним цілим числом');
  }

  if (!Number.isInteger(top) || top <= 0) {
    throw new Error('--top має бути додатним цілим числом');
  }

  const outcome = await search(query, k);

  console.log(`Запит: "${outcome.query}"`);
  console.log(
    `Відмова: ${outcome.refusal.refuse ? 'так' : 'ні'} — ${outcome.refusal.reason}`,
  );
  console.log(
    `Косинус найкращого: ${outcome.bestCosine.toFixed(4)} · слова запиту знайдено: ${outcome.hasKeywordMatch ? 'так' : 'ні'}`,
  );
  console.log('');

  outcome.hits.forEach((hit, index) => {
    console.log(
      `${index + 1}. ${formatCitation({ ...hit, id: hit.chunkId })} · cosine ${hit.cosine.toFixed(4)} · bm25 ${hit.bm25.toFixed(3)} · rrf ${hit.rrf.toFixed(5)}`,
    );
  });

  if (process.argv.includes('--answer')) {
    const answer = await answerWithContext(query, outcome.hits);

    console.log('');
    console.log('Відповідь:');
    console.log(answer.text);
    console.log('');
    console.log(
      `Цитати: ${answer.citationIds.join(', ') || 'немає'}`,
    );
    console.log(
      `Проблеми валідації: ${
        answer.problems.length > 0
          ? answer.problems.join(' ')
          : 'немає'
      }`,
    );
  }

  if (process.argv.includes('--explain')) {
    console.log('');

    const rows = Math.min(
      top,
      Math.max(
        outcome.vector.length,
        outcome.keyword.length,
        outcome.fused.length,
      ),
    );

    const vectorRows: string[] = [];
    const keywordRows: string[] = [];
    const fusedRows: string[] = [];

    for (let index = 0; index < rows; index += 1) {
      const vector = outcome.vector[index];
      const keyword = outcome.keyword[index];
      const fused = outcome.fused[index];

      vectorRows.push(
        `${String(index + 1).padStart(2)}  ${vector?.id ?? '—'}  ${(vector?.score ?? 0).toFixed(4)}`,
      );
      keywordRows.push(
        `${String(index + 1).padStart(2)}  ${keyword?.id ?? '—'}  ${(keyword?.score ?? 0).toFixed(3)}`,
      );
      fusedRows.push(
        `${String(index + 1).padStart(2)}  ${fused?.id ?? '—'}  ${(fused?.score ?? 0).toFixed(5)}`,
      );
    }

    const columns = [
      column('вектор (cosine)', vectorRows, 30),
      column('слова (BM25)', keywordRows, 30),
      column('RRF (k=60)', fusedRows, 30),
    ];

    for (let line = 0; line < columns[0]!.length; line += 1) {
      console.log(
        columns.map((items) => items[line] ?? '').join('').trimEnd(),
      );
    }
  }
}

main().catch((error: unknown) => {
  console.error(
    'Помилка пошуку:',
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
});
