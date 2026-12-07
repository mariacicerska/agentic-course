/**
 * Побудова векторного індексу корпусу (крок 04).
 *
 *   npm run index
 *   npm run index -- --corpus corpus --out data/index.json
 *
 * За замовчуванням використовується локальна Ollama (безкоштовно, без ключів).
 */

import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';

import { ollamaEmbedder } from '../src/rag/embed';
import { createIndex, type CorpusDocument } from '../src/rag/indexer';

function argument(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);

  if (index === -1) {
    return fallback;
  }

  return process.argv[index + 1] ?? fallback;
}

function median(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }

  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2 === 0
    ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
    : (sorted[middle] ?? 0);
}

async function main(): Promise<void> {
  const corpusDir = resolve(argument('--corpus', 'corpus'));
  const outputPath = resolve(argument('--out', 'data/index.json'));
  const model = argument(
    '--model',
    process.env.EMBED_MODEL ?? 'nomic-embed-text:latest',
  );

  const files = (await readdir(corpusDir))
    .filter((file) => /\.(md|txt)$/i.test(file))
    .sort();

  if (files.length === 0) {
    throw new Error(`У ${corpusDir} немає файлів .md або .txt`);
  }

  const documents: CorpusDocument[] = [];

  for (const file of files) {
    const fullPath = join(corpusDir, file);

    documents.push({
      id: basename(file, extname(file)),
      path: relative(process.cwd(), fullPath).replace(/\\/g, '/'),
      text: await readFile(fullPath, 'utf8'),
    });
  }

  const embedder = ollamaEmbedder(model, 768);
  const startedAt = Date.now();
  const index = await createIndex(documents, embedder);
  const elapsedSeconds = (Date.now() - startedAt) / 1000;

  const serialized = `${JSON.stringify(index)}\n`;

  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, serialized, 'utf8');

  for (const document of index.documents) {
    const chunks = index.chunks.filter(
      (chunk) => chunk.docId === document.id,
    ).length;

    console.log(
      `  ${document.id}: ${document.chars} симв. → ${chunks} фрагм.`,
    );
  }

  const lengths = index.chunks.map((chunk) => chunk.end - chunk.start);

  console.log('');
  console.log(`документів:    ${index.documents.length}`);
  console.log(`фрагментів:    ${index.chunks.length}`);
  console.log(
    `довжина:       медіана ${Math.round(median(lengths))}, мін ${Math.min(...lengths)}, макс ${Math.max(...lengths)} симв.`,
  );
  console.log(
    `ембедер:       ${index.embedder}, ${index.dimensions} вимірів`,
  );
  console.log(
    `${relative(process.cwd(), outputPath).replace(/\\/g, '/')}: ${(Buffer.byteLength(serialized) / 1024 / 1024).toFixed(2)} МБ`,
  );
  console.log(`час побудови:  ${elapsedSeconds.toFixed(1)} с`);
}

main().catch((error: unknown) => {
  console.error(
    'Помилка індексації:',
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
});
