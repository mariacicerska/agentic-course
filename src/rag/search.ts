/**
 * Гібридний пошук (крок 05): векторна гілка + BM25 + RRF.
 * Вектор запиту рахується тим самим ембедером, що й індекс.
 */

import { cosineSimilarity } from 'ai';

import {
  buildBm25,
  searchBm25,
  type Bm25Result,
} from './bm25';
import { ollamaEmbedder, type Embedder } from './embed';
import { rrf, type RrfResult } from './rrf';
import { loadIndex, type IndexChunk, type IndexFile } from './store';

/** Скільки бере кожна гілка до злиття. */
export const BRANCH_K = 20;

/** Скільки фрагментів бачить модель. */
export const DEFAULT_K = 5;

/** Мінімальний косинус найкращого фрагмента для відповіді. */
export const REFUSAL_MIN_COSINE = 0.52;

export interface SearchDeps {
  readonly index?: IndexFile;
  readonly embedder?: Embedder;
}

export interface RankedChunk {
  readonly id: string;
  readonly score: number;
}

export interface SearchHit {
  readonly chunkId: string;
  readonly docId: string;
  readonly heading: string;
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly cosine: number;
  readonly bm25: number;
  readonly rrf: number;
}

export interface RefusalDecision {
  readonly refuse: boolean;
  readonly reason: string;
}

export interface SearchOutcome {
  readonly query: string;
  readonly hits: SearchHit[];
  readonly vector: RankedChunk[];
  readonly keyword: Bm25Result[];
  readonly fused: RrfResult[];
  readonly bestCosine: number;
  readonly hasKeywordMatch: boolean;
  readonly refusal: RefusalDecision;
}

export function rankVector(
  queryVector: readonly number[],
  chunks: readonly IndexChunk[],
  topK: number,
): RankedChunk[] {
  return chunks
    .map((chunk) => ({
      id: chunk.id,
      score: cosineSimilarity([...queryVector], [...chunk.vector]),
    }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, topK);
}

export function rankKeyword(
  query: string,
  chunks: readonly IndexChunk[],
  topK: number,
): Bm25Result[] {
  const index = buildBm25(
    chunks.map((chunk) => ({ id: chunk.id, text: chunk.text })),
  );

  return searchBm25(index, query, topK);
}

export function fuse(
  vectorIds: readonly string[],
  keywordIds: readonly string[],
): RrfResult[] {
  return rrf([vectorIds, keywordIds]);
}

/**
 * Поріг відмови НЕ базується на RRF: бал RRF залежить лише від рангів і
 * майже однаковий для впевненої та випадкової відповіді. Дивимося на
 * косинус найкращого фрагмента і на наявність хоч одного слова запиту.
 */
export function shouldRefuse(
  bestCosine: number,
  hasKeywordMatch: boolean,
  minCosine = REFUSAL_MIN_COSINE,
): RefusalDecision {
  if (bestCosine < minCosine) {
    return {
      refuse: true,
      reason: `Косинус найкращого фрагмента ${bestCosine.toFixed(3)} < ${minCosine}`,
    };
  }

  if (!hasKeywordMatch) {
    return {
      refuse: false,
      reason:
        'Слів запиту немає в жодному фрагменті, але косинус вище порога',
    };
  }

  return { refuse: false, reason: 'Є і змістовий збіг, і спільне слово' };
}

async function resolveDeps(
  deps: SearchDeps | undefined,
): Promise<{ index: IndexFile; embedder: Embedder }> {
  const embedder = deps?.embedder ?? ollamaEmbedder();
  const index =
    deps?.index ?? (await loadIndex('data/index.json', embedder));

  return { index, embedder };
}

export async function search(
  query: string,
  k = DEFAULT_K,
  deps?: SearchDeps,
): Promise<SearchOutcome> {
  const normalizedQuery = query.trim();

  if (!normalizedQuery) {
    throw new Error('Порожній пошуковий запит');
  }

  const { index, embedder } = await resolveDeps(deps);
  const queryVector = await embedder.embedQuery(normalizedQuery);

  const vector = rankVector(queryVector, index.chunks, BRANCH_K);
  const keyword = rankKeyword(normalizedQuery, index.chunks, BRANCH_K);
  const fused = fuse(
    vector.map((item) => item.id),
    keyword.map((item) => item.id),
  );

  const chunksById = new Map(
    index.chunks.map((chunk) => [chunk.id, chunk]),
  );
  const cosineById = new Map(vector.map((item) => [item.id, item.score]));
  const bm25ById = new Map(keyword.map((item) => [item.id, item.score]));
  const bestCosine = vector[0]?.score ?? 0;
  const hasKeywordMatch = keyword.length > 0;
  const refusal = shouldRefuse(bestCosine, hasKeywordMatch);

  const hits: SearchHit[] = [];

  for (const item of fused) {
    if (hits.length >= k) break;

    const chunk = chunksById.get(item.id);

    if (!chunk) continue;

    hits.push({
      chunkId: chunk.id,
      docId: chunk.docId,
      heading: chunk.heading,
      start: chunk.start,
      end: chunk.end,
      text: chunk.text,
      cosine: cosineById.get(chunk.id) ?? 0,
      bm25: bm25ById.get(chunk.id) ?? 0,
      rrf: item.score,
    });
  }

  return {
    query: normalizedQuery,
    hits,
    vector,
    keyword,
    fused,
    bestCosine,
    hasKeywordMatch,
    refusal,
  };
}
