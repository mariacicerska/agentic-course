
/**
 * Reciprocal Rank Fusion.
 * Об'єднує результати різних пошукових гілок за їхніми рангами.
 *
 * score(document) = Σ 1 / (k + rank)
 * Ранг починається з 1.
 */

export const RRF_K = 60;

export interface RrfResult {
  readonly id: string;
  readonly score: number;
}

export function rrf(
  lists: readonly (readonly string[])[],
  k = RRF_K,
): RrfResult[] {
  if (!Number.isFinite(k) || k <= 0) {
    throw new Error('Параметр k має бути додатним числом');
  }

  const scores = new Map<string, number>();

  for (const list of lists) {
    list.forEach((id, index) => {
      const contribution = 1 / (k + index + 1);

      scores.set(
        id,
        (scores.get(id) ?? 0) + contribution,
      );
    });
  }

  return [...scores.entries()]
    .map(([id, score]) => ({ id, score }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.id.localeCompare(b.id),
    );
}
