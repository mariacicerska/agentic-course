
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface SearchChunk {
  id: string;
  title: string;
  url: string;
  text: string;
  embedding: number[];
}

interface SearchIndex {
  model: string;
  chunks: SearchChunk[];
}

export interface SearchResult {
  id: string;
  title: string;
  url: string;
  text: string;
  score: number;
}

interface RankedChunk {
  chunk: SearchChunk;
  score: number;
}

const MODEL = 'nomic-embed-text';
const OLLAMA_URL =
  process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434';

const INDEX_PATH = join(
  process.cwd(),
  'data',
  'baseline',
  'search-index.json',
);

const SOURCES = [
  { file: '01-appetite.html', url: 'https://docs.python.org/3/tutorial/appetite.html' },
  { file: '02-interpreter.html', url: 'https://docs.python.org/3/tutorial/interpreter.html' },
  { file: '03-introduction.html', url: 'https://docs.python.org/3/tutorial/introduction.html' },
  { file: '04-controlflow.html', url: 'https://docs.python.org/3/tutorial/controlflow.html' },
  { file: '05-datastructures.html', url: 'https://docs.python.org/3/tutorial/datastructures.html' },
  { file: '06-modules.html', url: 'https://docs.python.org/3/tutorial/modules.html' },
  { file: '07-inputoutput.html', url: 'https://docs.python.org/3/tutorial/inputoutput.html' },
  { file: '08-errors.html', url: 'https://docs.python.org/3/tutorial/errors.html' },
  { file: '09-classes.html', url: 'https://docs.python.org/3/tutorial/classes.html' },
  { file: '10-stdlib.html', url: 'https://docs.python.org/3/tutorial/stdlib.html' },
  { file: '11-venv.html', url: 'https://docs.python.org/3/tutorial/venv.html' },
];

const RRF_K = 60;
const RRF_CANDIDATES = 20;
const BM25_K1 = 1.5;
const BM25_B = 0.75;

export function decodeHtmlEntities(text: string): string {
  const namedEntities: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    mdash: '—',
    ndash: '–',
    hellip: '…',
    rsquo: '’',
    lsquo: '‘',
    rdquo: '”',
    ldquo: '“',
    copy: '©',
    reg: '®',
    trade: '™',
    raquo: '»',
    laquo: '«',
    para: '¶',
  };

  return text
    .replace(/&#(\d+);?/g, (_match, code: string) => {
      const value = Number(code);
      try {
        return Number.isFinite(value) ? String.fromCodePoint(value) : ' ';
      } catch {
        return ' ';
      }
    })
    .replace(/&#x([0-9a-f]+);?/gi, (_match, code: string) => {
      const value = Number.parseInt(code, 16);
      try {
        return Number.isFinite(value) ? String.fromCodePoint(value) : ' ';
      } catch {
        return ' ';
      }
    })
    .replace(
      /&([a-z][a-z0-9]+);/gi,
      (match, name: string) => namedEntities[name.toLowerCase()] ?? match,
    );
}

interface HtmlElementRange {
  start: number;
  contentStart: number;
  contentEnd: number;
  end: number;
}

function findElementRange(
  html: string,
  tagName: string,
  openingIndex: number,
  openingTagEnd: number,
): HtmlElementRange | null {
  const tagPattern = new RegExp(`<\\/?${tagName}\\b[^>]*>`, 'gi');
  tagPattern.lastIndex = openingIndex;

  let depth = 0;
  const contentStart = openingTagEnd;
  let match: RegExpExecArray | null;

  while ((match = tagPattern.exec(html)) !== null) {
    const token = match[0];
    const isClosing = /^<\//.test(token);
    const isSelfClosing = /\/\s*>$/.test(token);

    if (isClosing) {
      depth--;
      if (depth === 0) {
        return {
          start: openingIndex,
          contentStart,
          contentEnd: match.index,
          end: tagPattern.lastIndex,
        };
      }
    } else if (!isSelfClosing) {
      depth++;
    }

    if (match.index === openingIndex && !isClosing && !isSelfClosing) {
      depth = 1;
    }
  }

  return null;
}

function findMatchingElement(
  html: string,
  tagName: string,
  matchesAttributes: (attributes: string) => boolean = () => true,
): HtmlElementRange | null {
  const openingTag = new RegExp(`<${tagName}\\b([^>]*)>`, 'gi');
  let match: RegExpExecArray | null;

  while ((match = openingTag.exec(html)) !== null) {
    const attributes = match[1] ?? '';

    if (!matchesAttributes(attributes)) {
      continue;
    }

    const range = findElementRange(
      html,
      tagName,
      match.index,
      openingTag.lastIndex,
    );

    if (range) {
      return range;
    }
  }

  return null;
}

export function extractMainContent(html: string): string {
  const selectors: Array<{
    tag: string;
    matches?: (attributes: string) => boolean;
  }> = [
    { tag: 'main' },
    {
      tag: 'div',
      matches: (attributes) =>
        /\brole\s*=\s*["']main["']/i.test(attributes),
    },
    {
      tag: 'div',
      matches: (attributes) =>
        /\bclass\s*=\s*["'][^"']*\bbody\b[^"']*["']/i.test(attributes),
    },
  ];

  for (const selector of selectors) {
    const range = findMatchingElement(html, selector.tag, selector.matches);

    if (range) {
      const content = html.slice(range.contentStart, range.contentEnd);
      if (content.length > 500) {
        return content;
      }
    }
  }

  const body = findMatchingElement(html, 'body');

  return body
    ? html.slice(body.contentStart, body.contentEnd)
    : html;
}

export function removeElements(
  html: string,
  tagName: string,
  matchesAttributes: (attributes: string) => boolean = () => true,
): string {
  let result = html;
  const openingTag = new RegExp(`<${tagName}\\b([^>]*)>`, 'gi');
  let searchFrom = 0;

  while (searchFrom < result.length) {
    openingTag.lastIndex = searchFrom;
    const match = openingTag.exec(result);

    if (!match) {
      break;
    }

    const attributes = match[1] ?? '';

    if (!matchesAttributes(attributes)) {
      searchFrom = openingTag.lastIndex;
      continue;
    }

    const range = findElementRange(
      result,
      tagName,
      match.index,
      openingTag.lastIndex,
    );

    if (!range) {
      searchFrom = openingTag.lastIndex;
      continue;
    }

    result =
      result.slice(0, range.start) +
      ' ' +
      result.slice(range.end);

    searchFrom = range.start + 1;
  }

  return result;
}

function cleanHtml(html: string): string {
  let text = extractMainContent(html);

  for (const tag of [
    'script',
    'style',
    'noscript',
    'svg',
    'nav',
    'header',
    'footer',
    'form',
    'button',
    'template',
  ]) {
    text = removeElements(text, tag);
  }

  for (const tag of ['div', 'aside', 'section']) {
    text = removeElements(
      text,
      tag,
      (attributes) =>
        /\brole\s*=\s*["']navigation["']/i.test(attributes) ||
        /\bclass\s*=\s*["'][^"']*(?:sidebar|related|breadcrumbs|headerlink|footer|toctree)[^"']*["']/i.test(
          attributes,
        ),
    );
  }

  text = text
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]*>/g, ' ');

  text = decodeHtmlEntities(text);

  return text
    .replace(/[\u00a0\u200b\u200e\u200f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getTitle(html: string, filename: string): string {
  const match =
    html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) ??
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);

  if (match?.[1]) {
    return cleanHtml(match[1]);
  }

  return filename.replace(/^\d+-/, '').replace('.html', '');
}

function splitText(text: string): string[] {
  const size = 1200;
  const overlap = 200;
  const chunks: string[] = [];
  let start = 0;

  while (start < text.length) {
    let end = Math.min(start + size, text.length);

    if (end < text.length) {
      const paragraphEnd = text.lastIndexOf('. ', end);
      const lineEnd = text.lastIndexOf('\n', end);
      const boundary = Math.max(paragraphEnd, lineEnd);

      if (boundary > start + size * 0.6) {
        end = boundary + 1;
      }
    }

    const part = text.slice(start, end).trim();

    if (part.length >= 100) {
      chunks.push(part);
    }

    if (end >= text.length) {
      break;
    }

    start = Math.max(start + 1, end - overlap);
  }

  return chunks;
}

async function getEmbeddings(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) {
    return [];
  }

  const response = await fetch(`${OLLAMA_URL}/api/embed`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: MODEL,
      input: texts,
    }),
  });

  if (!response.ok) {
    throw new Error(`Embedding request failed: ${response.status}`);
  }

  const data = (await response.json()) as {
    embeddings?: number[][];
  };

  if (
    !data.embeddings ||
    data.embeddings.length !== texts.length ||
    data.embeddings.some(
      (embedding) =>
        !Array.isArray(embedding) ||
        embedding.length === 0 ||
        embedding.some((value) => !Number.isFinite(value)),
    )
  ) {
    throw new Error('Invalid embeddings response from Ollama');
  }

  return data.embeddings;
}

export async function buildSearchIndex(): Promise<number> {
  const documents: Omit<SearchChunk, 'embedding'>[] = [];

  const documentsDirectory = join(
    process.cwd(),
    'data',
    'python-docs',
  );

  for (const source of SOURCES) {
    const filePath = join(documentsDirectory, source.file);
    const html = await readFile(filePath, 'utf8');

    const title = getTitle(html, source.file);
    const text = cleanHtml(html);
    const parts = splitText(text);

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];

      if (!part) {
        continue;
      }

      documents.push({
        id: `${source.file}:${i + 1}`,
        title,
        url: source.url,
        text: part,
      });
    }
  }

  if (documents.length === 0) {
    throw new Error('No document chunks were created');
  }

  const embeddings = await getEmbeddings(
    documents.map((document) => document.text),
  );

  const chunks: SearchChunk[] = documents.map((document, index) => {
    const embedding = embeddings[index];

    if (!embedding) {
      throw new Error(`Missing embedding for ${document.id}`);
    }

    return {
      ...document,
      embedding,
    };
  });

  const index: SearchIndex = {
    model: MODEL,
    chunks,
  };

  await mkdir(join(process.cwd(), 'data', 'baseline'), {
    recursive: true,
  });

  await writeFile(INDEX_PATH, JSON.stringify(index), 'utf8');

  return chunks.length;
}

function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) {
    return 0;
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    const valueA = a[i];
    const valueB = b[i];

    if (valueA === undefined || valueB === undefined) {
      return 0;
    }

    dot += valueA * valueB;
    normA += valueA * valueA;
    normB += valueB * valueB;
  }

  if (normA === 0 || normB === 0) {
    return 0;
  }

  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function bm25Search(
  query: string,
  chunks: SearchChunk[],
): RankedChunk[] {
  const queryTerms = [...new Set(tokenize(query))];

  if (queryTerms.length === 0 || chunks.length === 0) {
    return [];
  }

  const tokenizedDocuments = chunks.map((chunk) =>
    tokenize(chunk.text),
  );

  const averageLength =
    tokenizedDocuments.reduce(
      (sum, tokens) => sum + tokens.length,
      0,
    ) / tokenizedDocuments.length;

  const documentFrequency = new Map<string, number>();

  for (const term of queryTerms) {
    let count = 0;

    for (const tokens of tokenizedDocuments) {
      if (tokens.includes(term)) {
        count++;
      }
    }

    documentFrequency.set(term, count);
  }

  const scored = chunks.map((chunk, index) => {
    const tokens = tokenizedDocuments[index] ?? [];
    const frequencies = new Map<string, number>();

    for (const token of tokens) {
      frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
    }

    let score = 0;

    for (const term of queryTerms) {
      const frequency = frequencies.get(term) ?? 0;

      if (frequency === 0) {
        continue;
      }

      const df = documentFrequency.get(term) ?? 0;
      const idf = Math.log(
        1 + (chunks.length - df + 0.5) / (df + 0.5),
      );

      const denominator =
        frequency +
        BM25_K1 *
          (1 -
            BM25_B +
            BM25_B * (tokens.length / (averageLength || 1)));

      score +=
        idf *
        ((frequency * (BM25_K1 + 1)) / denominator);
    }

    return { chunk, score };
  });

  return scored
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);
}

function semanticSearch(
  queryEmbedding: number[],
  chunks: SearchChunk[],
): RankedChunk[] {
  return chunks
    .map((chunk) => ({
      chunk,
      score: Math.max(
        0,
        cosineSimilarity(queryEmbedding, chunk.embedding),
      ),
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);
}

function reciprocalRankFusion(
  semanticResults: RankedChunk[],
  keywordResults: RankedChunk[],
): SearchResult[] {
  const scores = new Map<
    string,
    { chunk: SearchChunk; score: number }
  >();

  function addRanks(results: RankedChunk[]): void {
    results.slice(0, RRF_CANDIDATES).forEach((result, index) => {
      const rank = index + 1;
      const contribution = 1 / (RRF_K + rank);
      const existing = scores.get(result.chunk.id);

      if (existing) {
        existing.score += contribution;
      } else {
        scores.set(result.chunk.id, {
          chunk: result.chunk,
          score: contribution,
        });
      }
    });
  }

  addRanks(semanticResults);
  addRanks(keywordResults);

  return [...scores.values()]
    .sort((a, b) => b.score - a.score)
    .map(({ chunk, score }) => ({
      id: chunk.id,
      title: chunk.title,
      url: chunk.url,
      text: chunk.text,
      score,
    }));
}

async function loadIndex(): Promise<SearchIndex> {
  const raw = await readFile(INDEX_PATH, 'utf8');
  const parsed = JSON.parse(raw) as SearchIndex;

  if (
    parsed.model !== MODEL ||
    !Array.isArray(parsed.chunks) ||
    parsed.chunks.length === 0
  ) {
    throw new Error('Invalid or empty search index');
  }

  for (const chunk of parsed.chunks) {
    if (
      typeof chunk.id !== 'string' ||
      typeof chunk.title !== 'string' ||
      typeof chunk.url !== 'string' ||
      typeof chunk.text !== 'string' ||
      !Array.isArray(chunk.embedding)
    ) {
      throw new Error('Search index contains an invalid chunk');
    }
  }

  return parsed;
}

export async function hybridSearch(
  query: string,
  limit = 5,
): Promise<SearchResult[]> {
  const normalizedQuery = query.trim();

  if (!normalizedQuery) {
    return [];
  }

  const safeLimit = Number.isFinite(limit)
    ? Math.min(20, Math.max(1, Math.floor(limit)))
    : 5;

  const index = await loadIndex();
  const queryEmbeddings = await getEmbeddings([normalizedQuery]);
  const queryEmbedding = queryEmbeddings[0];

  if (!queryEmbedding) {
    throw new Error('Query embedding was not returned');
  }

  const semanticResults = semanticSearch(
    queryEmbedding,
    index.chunks,
  );

  const keywordResults = bm25Search(
    normalizedQuery,
    index.chunks,
  );

  return reciprocalRankFusion(
    semanticResults,
    keywordResults,
  ).slice(0, safeLimit);
}
