/**
 * RRF (крок 05): зводить кілька ранжувань в одне, не порівнюючи їхніх балів.
 * score(d) = Σ 1/(k + rank_i(d)), ранги з 1, відсутній документ додає 0.
 * Cormack, Clarke, Buettcher, SIGIR '09.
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

  const total = new Map<string, number>();

  for (const list of lists) {
    list.forEach((id, index) => {
      // index + 1: ранг рахується з одиниці
      total.set(id, (total.get(id) ?? 0) + 1 / (k + index + 1));
    });
  }

  return [...total.entries()]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
