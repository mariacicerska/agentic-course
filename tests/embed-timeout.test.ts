import { describe, expect, it } from 'vitest';

import {
  EMBED_TIMEOUT_MS,
  ollamaEmbedder,
  type FetchLike,
} from '../src/rag/embed';

/** Підроблений fetch, який не відповідає ніколи, доки його не скасує сигнал. */
const hangingFetch: FetchLike = (_url, init) =>
  new Promise<Response>((_resolve, reject) => {
    init.signal?.addEventListener(
      'abort',
      () => reject(init.signal?.reason),
      { once: true },
    );
  });

function okFetch(embeddings: number[][]): FetchLike {
  return async () =>
    ({
      ok: true,
      status: 200,
      json: async () => ({ embeddings }),
    }) as unknown as Response;
}

describe('ollamaEmbedder: тайм-аут і помилки без мережі', () => {
  it('обмеження за замовчуванням — 60 секунд', () => {
    expect(EMBED_TIMEOUT_MS).toBe(60_000);
  });

  it('передає AbortSignal у запит', async () => {
    let seenSignal: AbortSignal | null | undefined;

    const embedder = ollamaEmbedder('test-model', 2, {
      timeoutMs: 1_000,
      fetch: async (_url, init) => {
        seenSignal = init.signal;
        return okFetch([[0.1, 0.2]])(_url, init);
      },
    });

    await expect(embedder.embedQuery('список Python')).resolves.toEqual([
      0.1, 0.2,
    ]);
    expect(seenSignal).toBeInstanceOf(AbortSignal);
  });

  it('завислі відповіді відхиляє з повідомленням про тайм-аут', async () => {
    const embedder = ollamaEmbedder('test-model', 2, {
      timeoutMs: 20,
      fetch: hangingFetch,
    });

    await expect(embedder.embedQuery('список Python')).rejects.toThrow(
      /Тайм-аут запиту до .*\/api\/embed/,
    );
  });

  it('HTTP-помилку як і раніше повідомляє зі статусом і тілом', async () => {
    const embedder = ollamaEmbedder('test-model', 2, {
      timeoutMs: 1_000,
      fetch: async () =>
        ({
          ok: false,
          status: 500,
          text: async () => 'boom',
        }) as unknown as Response,
    });

    await expect(embedder.embedQuery('список Python')).rejects.toThrow(
      /\/api\/embed 500: boom/,
    );
  });
});
