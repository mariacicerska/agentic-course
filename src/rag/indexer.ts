/**
 * Побудова індексу з корпусу (крок 04).
 * Читання файлів і виклик ембедера винесені сюди, щоб CLI був тонким,
 * а тести могли передати підроблений ембедер і тексти в пам'яті.
 */

import { chunkDocument, normalize, RULE, type ChunkRule } from './chunk';
import type { Embedder } from './embed';
import {
  NORMALIZATION,
  sha256,
  type IndexChunk,
  type IndexDocument,
  type IndexFile,
} from './store';

export interface CorpusDocument {
  readonly id: string;
  readonly path: string;
  readonly text: string;
}

export async function createIndex(
  documents: readonly CorpusDocument[],
  embedder: Embedder,
  rule: ChunkRule = RULE,
): Promise<IndexFile> {
  if (documents.length === 0) {
    throw new Error('Корпус порожній');
  }

  const ids = new Set<string>();

  for (const document of documents) {
    if (ids.has(document.id)) {
      throw new Error(`Повторний id документа: ${document.id}`);
    }

    ids.add(document.id);
  }

  const indexDocuments: IndexDocument[] = [];
  const pending: Array<Omit<IndexChunk, 'vector'>> = [];

  for (const document of documents) {
    const text = normalize(document.text);

    indexDocuments.push({
      id: document.id,
      path: document.path,
      sha256: sha256(text),
      chars: text.length,
    });

    for (const chunk of chunkDocument(document.id, text, rule)) {
      pending.push({
        id: chunk.id,
        docId: chunk.docId,
        heading: chunk.heading,
        start: chunk.start,
        end: chunk.end,
        text: chunk.text,
      });
    }
  }

  const vectors = await embedder.embedDocuments(
    pending.map((chunk) => chunk.text),
  );

  if (vectors.length !== pending.length) {
    throw new Error(
      `Ембедер повернув ${vectors.length} векторів для ${pending.length} фрагментів`,
    );
  }

  const chunks: IndexChunk[] = pending.map((chunk, index) => {
    const vector = vectors[index];

    if (!vector || vector.length !== embedder.dimensions) {
      throw new Error(
        `Некоректний вектор для ${chunk.id}: очікував ${embedder.dimensions} вимірів`,
      );
    }

    return { ...chunk, vector: [...vector] };
  });

  return {
    version: 1,
    embedder: embedder.id,
    dimensions: embedder.dimensions,
    rule,
    normalization: NORMALIZATION,
    documents: indexDocuments,
    chunks,
  };
}
