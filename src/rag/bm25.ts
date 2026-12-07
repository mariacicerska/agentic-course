/**
 * BM25 (крок 05): пошук за словами. Своя реалізація — щоб k1 і b були видні,
 * а тести проходили без залежностей і без мережі.
 *
 * k1 = 1,2 і b = 0,75 — ті самі значення, що жорстко зашиті у функції bm25()
 * SQLite FTS5. Ми їх НЕ підбирали: це загальноприйнятий відправний пункт.
 */

export interface Bm25Options {
  readonly k1: number;
  readonly b: number;
}

export const BM25: Bm25Options = { k1: 1.2, b: 0.75 };

/**
 * Токенізація під українську. \w у JavaScript НЕ бачить кирилиці — з ним
 * індекс вийшов би порожнім. Беремо \p{L} і \p{N} з прапорцем u.
 * Стемінгу немає: «документи» і «документ» — різні терміни.
 */
export function tokenize(text: string): string[] {
  return (
    text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  ).filter((token) => token.length > 1);
}

export interface Bm25Document {
  readonly id: string;
  readonly length: number;
  readonly tf: Map<string, number>;
}

export interface Bm25Index {
  readonly docs: Bm25Document[];
  readonly df: Map<string, number>;
  readonly avgLength: number;
  readonly options: Bm25Options;
}

export interface Bm25Result {
  readonly id: string;
  readonly score: number;
}

export function buildBm25(
  input: readonly { id: string; text: string }[],
  options: Bm25Options = BM25,
): Bm25Index {
  if (
    !Number.isFinite(options.k1) ||
    options.k1 <= 0 ||
    !Number.isFinite(options.b) ||
    options.b < 0 ||
    options.b > 1
  ) {
    throw new Error('Некоректні параметри BM25');
  }

  const df = new Map<string, number>();

  const docs = input.map(({ id, text }) => {
    const terms = tokenize(text);
    const tf = new Map<string, number>();

    for (const term of terms) {
      tf.set(term, (tf.get(term) ?? 0) + 1);
    }

    for (const term of tf.keys()) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }

    return { id, length: terms.length, tf };
  });

  const avgLength =
    docs.reduce((sum, doc) => sum + doc.length, 0) / (docs.length || 1);

  return { docs, df, avgLength, options };
}

export function searchBm25(
  index: Bm25Index,
  query: string,
  topK = 20,
): Bm25Result[] {
  const { k1, b } = index.options;
  const total = index.docs.length;
  const terms = tokenize(query);

  return index.docs
    .map((doc) => {
      let score = 0;

      for (const term of terms) {
        const frequency = doc.tf.get(term);

        if (frequency === undefined) continue;

        const documentFrequency = index.df.get(term) ?? 0;
        const idf = Math.log(
          1 + (total - documentFrequency + 0.5) / (documentFrequency + 0.5),
        );

        score +=
          idf *
          ((frequency * (k1 + 1)) /
            (frequency +
              k1 *
                (1 - b + (b * doc.length) / index.avgLength)));
      }

      return { id: doc.id, score };
    })
    // 0 означає «жодного слова запиту немає» — такий фрагмент у список не йде.
    .filter((result) => result.score > 0)
    // Другий ключ сортування — id: інакше порядок рівних балів залежить від збірки.
    .sort((a, b2) => b2.score - a.score || a.id.localeCompare(b2.id))
    .slice(0, topK);
}
