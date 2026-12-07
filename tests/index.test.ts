import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { chunkDocument, normalize, RULE } from '../src/rag/chunk';
import { fakeEmbedder } from '../src/rag/embed';
import { createIndex } from '../src/rag/indexer';
import { loadIndex, sha256 } from '../src/rag/store';

const document = `# Інструкція

## Розділ 1

${'А'.repeat(900)}

${'Б'.repeat(900)}

## Розділ 2

${'В'.repeat(300)}

\`\`\`python
# це коментар у коді, а не заголовок
print('ok')
\`\`\`
`;

describe('chunkDocument', () => {
  it('тримає інваріант зсувів', () => {
    const text = normalize(document);

    for (const chunk of chunkDocument('doc-01', document)) {
      expect(chunk.text).toBe(text.slice(chunk.start, chunk.end));
    }
  });

  it('не перевищує максимум', () => {
    for (const chunk of chunkDocument('doc-01', document)) {
      expect(chunk.end - chunk.start).toBeLessThanOrEqual(RULE.maxChars);
    }
  });

  it('веде шлях заголовків і не плутає коментар у коді з заголовком', () => {
    const headings = chunkDocument('doc-01', document).map(
      (chunk) => chunk.heading,
    );

    expect(headings).toContain('Інструкція › Розділ 1');
    expect(headings).toContain('Інструкція › Розділ 2');
    expect(headings.some((heading) => heading.includes('це коментар'))).toBe(
      false,
    );
  });

  it('детермінований: ті самі id на тому самому вході', () => {
    const first = chunkDocument('doc-01', document).map((chunk) => chunk.id);
    const second = chunkDocument('doc-01', document).map((chunk) => chunk.id);

    expect(first).toEqual(second);
  });

  it('відхиляє некоректне правило', () => {
    expect(() =>
      chunkDocument('doc-01', document, {
        maxChars: 100,
        minChars: 10,
        overlapChars: 100,
      }),
    ).toThrow();
  });
});

describe('fakeEmbedder', () => {
  it('детермінований, нормалізований і заданої розмірності', async () => {
    const embedder = fakeEmbedder(16);
    const first = await embedder.embedQuery('список Python');
    const second = await embedder.embedQuery('список Python');

    expect(first).toEqual(second);
    expect(first).toHaveLength(16);
    expect(Math.hypot(...first)).toBeCloseTo(1, 10);
  });
});

describe('createIndex', () => {
  it('будує фрагменти, які розвʼязуються назад у документи', async () => {
    const documents = [
      {
        id: 'doc-01',
        path: 'corpus/doc-01.md',
        text: `# Перший\n\n${'Текст. '.repeat(400)}`,
      },
      {
        id: 'doc-02',
        path: 'corpus/doc-02.md',
        text: '# Другий\n\nКороткий документ.',
      },
    ];

    const embedder = fakeEmbedder(16);
    const index = await createIndex(documents, embedder);

    expect(index.documents).toHaveLength(2);
    expect(index.chunks.length).toBeGreaterThan(0);
    expect(index.embedder).toBe(embedder.id);
    expect(index.dimensions).toBe(16);

    const byId = new Map(
      documents.map((item) => [item.id, normalize(item.text)]),
    );

    for (const chunk of index.chunks) {
      expect(chunk.vector).toHaveLength(16);
      expect(byId.get(chunk.docId)?.slice(chunk.start, chunk.end)).toBe(
        chunk.text,
      );
    }
  });

  it('відхиляє повторні id документів', async () => {
    await expect(
      createIndex(
        [
          { id: 'doc-01', path: 'a.md', text: 'a' },
          { id: 'doc-01', path: 'b.md', text: 'b' },
        ],
        fakeEmbedder(8),
      ),
    ).rejects.toThrow(/Повторний id/);
  });
});

describe('data/index.json', () => {
  it('має 10–40 документів і 768 вимірів', async () => {
    const index = await loadIndex();

    expect(index.documents.length).toBeGreaterThanOrEqual(10);
    expect(index.documents.length).toBeLessThanOrEqual(40);
    expect(index.dimensions).toBe(768);
  });

  it('усі вектори однакової розмірності', async () => {
    const index = await loadIndex();

    for (const chunk of index.chunks) {
      expect(chunk.vector).toHaveLength(index.dimensions);
    }
  });

  it('кожен фрагмент розвʼязується назад у файл колекції', async () => {
    const index = await loadIndex();
    const texts = new Map(
      index.documents.map((document) => [
        document.id,
        normalize(readFileSync(document.path, 'utf8')),
      ]),
    );

    for (const chunk of index.chunks) {
      const text = texts.get(chunk.docId);

      expect(text, `немає документа ${chunk.docId}`).toBeDefined();
      expect(text!.slice(chunk.start, chunk.end)).toBe(chunk.text);
    }
  });

  it('документи не змінювалися після побудови індексу', async () => {
    const index = await loadIndex();

    for (const document of index.documents) {
      expect(
        sha256(normalize(readFileSync(document.path, 'utf8'))),
        `${document.id} змінився — npm run index`,
      ).toBe(document.sha256);
    }
  });
});
