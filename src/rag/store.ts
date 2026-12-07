/**
 * Формат і завантаження векторного індексу (крок 04).
 * Індекс — звичайний JSON у репозиторії; для 10–40 документів цього досить.
 */

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import type { ChunkRule } from './chunk';
import type { Embedder } from './embed';

export interface IndexDocument {
  readonly id: string;
  readonly path: string;
  readonly sha256: string;
  readonly chars: number;
}

export interface IndexChunk {
  readonly id: string;
  readonly docId: string;
  readonly heading: string;
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly vector: number[];
}

export interface IndexFile {
  readonly version: 1;
  readonly embedder: string;
  readonly dimensions: number;
  readonly rule: ChunkRule;
  readonly normalization: string;
  readonly documents: IndexDocument[];
  readonly chunks: IndexChunk[];
}

export const NORMALIZATION =
  'BOM видалено; CRLF → LF; кінцеві пробіли й табуляції в рядках обрізано';

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function assertIndex(value: unknown): asserts value is IndexFile {
  if (!isRecord(value)) {
    throw new Error('Індекс: очікувався JSON-об’єкт');
  }

  if (value.version !== 1) {
    throw new Error('Індекс: непідтримувана версія');
  }

  if (typeof value.embedder !== 'string' || value.embedder.length === 0) {
    throw new Error('Індекс: відсутній ідентифікатор ембедера');
  }

  if (
    typeof value.dimensions !== 'number' ||
    !Number.isInteger(value.dimensions) ||
    value.dimensions <= 0
  ) {
    throw new Error('Індекс: некоректна розмірність');
  }

  if (typeof value.normalization !== 'string') {
    throw new Error('Індекс: відсутній опис нормалізації');
  }

  if (!isRecord(value.rule)) {
    throw new Error('Індекс: відсутнє правило фрагментації');
  }

  for (const key of ['maxChars', 'minChars', 'overlapChars'] as const) {
    if (typeof value.rule[key] !== 'number') {
      throw new Error(`Індекс: у правилі відсутнє ${key}`);
    }
  }

  if (!Array.isArray(value.documents) || value.documents.length === 0) {
    throw new Error('Індекс: немає документів');
  }

  if (!Array.isArray(value.chunks) || value.chunks.length === 0) {
    throw new Error('Індекс: немає фрагментів');
  }

  for (const document of value.documents) {
    if (
      !isRecord(document) ||
      typeof document.id !== 'string' ||
      typeof document.path !== 'string' ||
      typeof document.sha256 !== 'string' ||
      typeof document.chars !== 'number'
    ) {
      throw new Error('Індекс: некоректний запис документа');
    }
  }

  for (const chunk of value.chunks) {
    if (
      !isRecord(chunk) ||
      typeof chunk.id !== 'string' ||
      typeof chunk.docId !== 'string' ||
      typeof chunk.heading !== 'string' ||
      typeof chunk.start !== 'number' ||
      typeof chunk.end !== 'number' ||
      typeof chunk.text !== 'string' ||
      !Array.isArray(chunk.vector) ||
      chunk.vector.length !== value.dimensions ||
      chunk.vector.some((item) => typeof item !== 'number')
    ) {
      throw new Error('Індекс: некоректний запис фрагмента');
    }

    if (
      !Number.isInteger(chunk.start) ||
      !Number.isInteger(chunk.end) ||
      chunk.start < 0 ||
      chunk.end < chunk.start
    ) {
      throw new Error('Індекс: некоректні зсуви фрагмента');
    }
  }
}

export async function loadIndex(
  path = 'data/index.json',
  expected?: Embedder,
): Promise<IndexFile> {
  const parsed: unknown = JSON.parse(await readFile(path, 'utf8'));

  assertIndex(parsed);

  if (expected) {
    if (parsed.embedder !== expected.id) {
      throw new Error(
        `Індекс зібрано ембедером ${parsed.embedder}, а очікується ${expected.id}. Перебудуйте індекс: npm run index`,
      );
    }

    if (parsed.dimensions !== expected.dimensions) {
      throw new Error(
        `Розмірність індексу ${parsed.dimensions}, а ембедера — ${expected.dimensions}`,
      );
    }
  }

  return parsed;
}
