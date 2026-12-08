/**
 * Ембедери для кроку 04: локальна Ollama і детермінована підробка для тестів.
 * Індексатор знає лише цей інтерфейс і не залежить від провайдера.
 */

export interface Embedder {
  /** Те, що потрапляє в заголовок індексу: 'ollama:nomic-embed-text:latest@768'. */
  readonly id: string;
  readonly dimensions: number;
  embedDocuments(texts: readonly string[]): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
}

type EmbedKind = 'document' | 'query';

/** Великий пакет перевантажує локальний runner Ollama, тому ембедимо частинами. */
const EMBED_BATCH_SIZE = 16;

const OLLAMA_URL =
  process.env.OLLAMA_URL ??
  process.env.OLLAMA_BASE_URL ??
  'http://127.0.0.1:11434';

/** Стеля очікування одного запиту ембедингу: без неї fetch може чекати вічно. */
export const EMBED_TIMEOUT_MS = 60_000;

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface OllamaEmbedderOptions {
  readonly fetch?: FetchLike;
  readonly timeoutMs?: number;
}

function assertVectors(
  vectors: unknown,
  count: number,
  dimensions: number,
): number[][] {
  if (!Array.isArray(vectors) || vectors.length !== count) {
    throw new Error(
      `/api/embed: очікував ${count} векторів, прийшло інше`,
    );
  }

  for (const vector of vectors) {
    if (
      !Array.isArray(vector) ||
      vector.length !== dimensions ||
      vector.some((value) => !Number.isFinite(value))
    ) {
      throw new Error(
        `/api/embed: вектор має бути масивом із ${dimensions} скінченних чисел`,
      );
    }
  }

  return vectors as number[][];
}

/**
 * `nomic-embed-text` асиметричний: документи й запити треба подавати
 * з різними префіксами, інакше пошук тихо деградує.
 */
export function ollamaEmbedder(
  model = 'nomic-embed-text:latest',
  dimensions = 768,
  options?: OllamaEmbedderOptions,
): Embedder {
  const call = async (
    input: readonly string[],
    kind: EmbedKind,
  ): Promise<number[][]> => {
    if (input.length === 0) {
      return [];
    }

    const prefixed = input.map((text) =>
      kind === 'document'
        ? `search_document: ${text}`
        : `search_query: ${text}`,
    );

    const send = options?.fetch ?? fetch;
    const timeoutMs = options?.timeoutMs ?? EMBED_TIMEOUT_MS;

    let response: Response;

    try {
      response = await send(`${OLLAMA_URL}/api/embed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          model,
          input: prefixed,
          truncate: false,
        }),
      });
    } catch (error) {
      if (
        error instanceof Error &&
        (error.name === 'TimeoutError' || error.name === 'AbortError')
      ) {
        throw new Error(
          `Тайм-аут запиту до ${OLLAMA_URL}/api/embed: перевищено ${timeoutMs / 1000} секунд`,
        );
      }

      throw error;
    }

    if (!response.ok) {
      throw new Error(
        `/api/embed ${response.status}: ${await response.text()}`,
      );
    }

    const data = (await response.json()) as { embeddings?: unknown };

    return assertVectors(data.embeddings, input.length, dimensions);
  };

  const embedDocuments = async (
    texts: readonly string[],
  ): Promise<number[][]> => {
    const vectors: number[][] = [];

    for (let start = 0; start < texts.length; start += EMBED_BATCH_SIZE) {
      vectors.push(
        ...(await call(
          texts.slice(start, start + EMBED_BATCH_SIZE),
          'document',
        )),
      );
    }

    return vectors;
  };

  return {
    id: `ollama:${model}@${dimensions}`,
    dimensions,
    embedDocuments,
    embedQuery: async (text) => {
      const vector = (await call([text], 'query'))[0];

      if (!vector) {
        throw new Error('Ollama не повернула вектор запиту');
      }

      return vector;
    },
  };
}

/**
 * Підробка для тестів: схожість тут — збіг слів, а не сенсу.
 * Це НЕ модель: вона перевіряє механіку індексу й пошуку без мережі.
 */
export function fakeEmbedder(dimensions = 64): Embedder {
  const vector = (text: string): number[] => {
    const result = new Array<number>(dimensions).fill(0);

    for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
      let hash = 2166136261; // FNV-1a

      for (let index = 0; index < word.length; index += 1) {
        hash ^= word.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
      }

      const bucket = Math.abs(hash) % dimensions;
      result[bucket] = (result[bucket] ?? 0) + 1;
    }

    const norm = Math.hypot(...result) || 1;

    return result.map((value) => value / norm);
  };

  return {
    id: `fake:fnv@${dimensions}`,
    dimensions,
    embedDocuments: async (texts) => texts.map(vector),
    embedQuery: async (text) => vector(text),
  };
}
