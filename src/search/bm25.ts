
/**
 * BM25 — пошук за словами для Lab 2.
 * Параметри: k1 = 1.2, b = 0.75.
 * Токенізація підтримує українські та англійські літери.
 */

export interface Bm25Options {
  readonly k1: number;
  readonly b: number;
}

export const BM25: Bm25Options = {
  k1: 1.2,
  b: 0.75,
};

export interface Bm25Document {
  readonly id: string;
  readonly length: number;
  readonly tf: Map<string, number>;
}

export interface Bm25Index {
  readonly docs: readonly Bm25Document[];
  readonly df: Map<string, number>;
  readonly avgLength: number;
  readonly options: Bm25Options;
}

export interface Bm25Result {
  readonly id: string;
  readonly score: number;
}

export function tokenize(text: string): string[] {
  return (
    text
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).filter((token) => token.length > 1);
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

    return {
      id,
      length: terms.length,
      tf,
    };
  });

  const totalLength = docs.reduce(
    (sum, doc) => sum + doc.length,
    0,
  );

  return {
    docs,
    df,
    avgLength: totalLength / (docs.length || 1),
    options,
  };
}

export function searchBm25(
  index: Bm25Index,
  query: string,
  topK = 20,
): Bm25Result[] {
  if (!Number.isInteger(topK) || topK < 1) {
    throw new Error('topK має бути додатним цілим числом');
  }

  if (index.docs.length === 0 || index.avgLength === 0) {
    return [];
  }

  const terms = tokenize(query);

  if (terms.length === 0) {
    return [];
  }

  const { k1, b } = index.options;
  const documentCount = index.docs.length;

  return index.docs
    .map((doc) => {
      let score = 0;

      for (const term of terms) {
        const frequency = doc.tf.get(term);

        if (frequency === undefined) {
          continue;
        }

        const documentFrequency = index.df.get(term) ?? 0;

        const idf = Math.log(
          1 +
            (documentCount - documentFrequency + 0.5) /
              (documentFrequency + 0.5),
        );

        const denominator =
          frequency +
          k1 *
            (1 - b + (b * doc.length) / index.avgLength);

        score +=
          idf *
          ((frequency * (k1 + 1)) / denominator);
      }

      return {
        id: doc.id,
        score,
      };
    })
    .filter((result) => result.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.id.localeCompare(b.id),
    )
    .slice(0, topK);
}
