/**
 * Чисті функції верифікатора: парсинг критеріїв, вибір diff, розбір JSON
 * і перевірка доказів. Без мережі та файлової системи — тому покриті тестами.
 */

import type { CriterionVerdict } from './schema';

export type Criterion = {
  id: string;
  description: string;
};

export const MAX_DIFF_CHARS = 11000;

export const DIFF_CHUNK_LINES = 100;

export function parseCriteria(markdown: string): Criterion[] {
  const lines = markdown.split(/\r?\n/);

  const headingIndex = lines.findIndex((line) =>
    /критерії приймання|acceptance criteria/i.test(line),
  );

  const section =
    headingIndex >= 0 ? lines.slice(headingIndex + 1) : lines;

  const criteria: Criterion[] = [];

  for (const line of section) {
    const trimmed = line.trim();

    if (!trimmed) continue;

    if (/^#{1,6}\s/.test(trimmed)) break;

    if (trimmed.startsWith('|')) {
      const cells = trimmed
        .split('|')
        .map((cell) => cell.trim())
        .filter(Boolean);

      const first = cells[0] ?? '';

      if (
        /^(id|№|номер|критерій|критерії|criterion|criteria|acceptance criteria)$/i.test(
          first,
        ) ||
        /^[\s:|-]+$/.test(trimmed.replace(/\|/g, ''))
      ) {
        continue;
      }

      const match = first.match(
        /^(AC-\d+|[A-Z]\d+|\d+(?:\.\d+)*)$/i,
      );

      if (match && cells.length >= 2) {
        criteria.push({
          id: match[1]!,
          description: cells.slice(1).join(' — '),
        });
      }

      continue;
    }

    const numbered = trimmed.match(
      /^(?:[-*]\s*)?(?:\*\*)?((?:AC-|A)?\d+(?:\.\d+)*|[A-Z]\d+)(?:\*\*)?[.)\s:–-]+(.+)$/i,
    );

    if (numbered) {
      criteria.push({
        id: numbered[1]!,
        description: numbered[2]!.replace(/\*\*/g, '').trim(),
      });
    }
  }

  const unique = new Map<string, Criterion>();

  for (const criterion of criteria) {
    if (criterion.description) {
      unique.set(criterion.id, criterion);
    }
  }

  return [...unique.values()];
}

export function checkDiffForSecrets(diff: string): void {
  const envFile =
    /^diff --git a\/(?:.*\/)?\.env(?:\.local)? b\/(?:.*\/)?\.env(?:\.local)?$/m;

  if (envFile.test(diff)) {
    throw new Error(
      'Diff містить .env або .env.local. Виключи ці файли.',
    );
  }

  const addedLines = diff
    .split(/\r?\n/)
    .filter((line) => line.startsWith('+') && !line.startsWith('+++'));

  const secretPattern =
    /(?:API_KEY|SECRET|TOKEN|PASSWORD)\s*[:=]\s*["']?([A-Za-z0-9_\-./]{20,})/i;

  for (const line of addedLines) {
    if (secretPattern.test(line)) {
      throw new Error(
        'У diff виявлено рядок, схожий на секретний ключ.',
      );
    }
  }
}

export function getCriterionKeywords(criterion: Criterion): string[] {
  const description = criterion.description.toLowerCase();

  const keywords =
    description.match(/[a-zа-яіїєґ0-9_-]{3,}/gi) ?? [];

  const aliases: string[] = [];

  if (
    /пошук|пошуков|фрагмент|чанк|індекс|документ|search|retriev|chunk|bm25|hybrid/i.test(
      description,
    )
  ) {
    aliases.push(
      'search',
      'hybrid',
      'hybrid-search',
      'bm25',
      'rrf',
      'chunk',
      'chunks',
      'index',
      'index-docs',
      'splittext',
      'buildsearchindex',
      'extracttext',
      'tokenize',
      'python-docs',
    );
  }

  if (/локальн|доступн|документ|local|document/i.test(description)) {
    aliases.push(
      'python-docs',
      'search-index.json',
      'search-index',
      'index-docs',
    );
  }

  if (/джерел|посилан|source|citation/i.test(description)) {
    aliases.push(
      'source',
      'sources',
      'citation',
      'url',
      'title',
      'reference',
    );
  }

  if (/відмов|непідтвердж|unsupported|abstain/i.test(description)) {
    aliases.push(
      'unknown',
      'insufficient',
      'evidence',
      'confidence',
      'refusal',
    );
  }

  if (/mcp/i.test(description)) {
    aliases.push(
      'mcp',
      'server',
      'tool',
      'search',
      'listtools',
      'calltool',
    );
  }

  if (/тест|автоматиз|test|coverage/i.test(description)) {
    aliases.push(
      'test',
      'describe',
      'it(',
      'expect(',
      'vitest',
      'verify',
    );
  }

  return [...new Set([...keywords, ...aliases])];
}

export function splitDiffIntoChunks(section: string): string[] {
  const lines = section.split(/\r?\n/);

  if (lines.length <= DIFF_CHUNK_LINES) {
    return [section];
  }

  const header = lines[0] ?? '';
  const remaining = lines.slice(1);

  const chunks: string[] = [];

  for (
    let start = 0;
    start < remaining.length;
    start += DIFF_CHUNK_LINES
  ) {
    const content = remaining.slice(
      start,
      start + DIFF_CHUNK_LINES,
    );

    chunks.push([header, ...content].join('\n'));
  }

  return chunks;
}

export function selectRelevantDiff(
  criterion: Criterion,
  diff: string,
): string {
  const firstDiffIndex = diff.search(/^diff --git /m);

  const workspaceEvidence =
    firstDiffIndex >= 0
      ? diff.slice(0, firstDiffIndex).trim()
      : '';

  const gitDiff =
    firstDiffIndex >= 0
      ? diff.slice(firstDiffIndex)
      : diff;

  const sections = gitDiff
    .split(/(?=^diff --git )/m)
    .filter((section) => section.trim().length > 0);

  const keywords = getCriterionKeywords(criterion);

  const candidates = sections.flatMap(
    (section, sectionIndex) => {
      const header = section.split(/\r?\n/, 1)[0] ?? '';
      const path = header.toLowerCase();

      return splitDiffIntoChunks(section).map(
        (chunk, chunkIndex) => {
          const normalized = chunk.toLowerCase();

          const pathScore = keywords.reduce(
            (total, keyword) =>
              total + (path.includes(keyword) ? 8 : 0),
            0,
          );

          const contentScore = keywords.reduce(
            (total, keyword) =>
              total + (normalized.includes(keyword) ? 1 : 0),
            0,
          );

          return {
            chunk,
            sectionIndex,
            chunkIndex,
            score: pathScore + contentScore,
          };
        },
      );
    },
  );

  const ranked = candidates.sort(
    (a, b) =>
      b.score - a.score ||
      a.sectionIndex - b.sectionIndex ||
      a.chunkIndex - b.chunkIndex,
  );

  const selected: string[] = [];
  let totalLength = workspaceEvidence.length;

  if (workspaceEvidence) {
    selected.push(
      `=== WORKSPACE EVIDENCE ===\n${workspaceEvidence}`,
    );
  }

  for (const item of ranked) {
    if (totalLength >= MAX_DIFF_CHARS) break;

    if (
      selected.includes(item.chunk) ||
      item.chunk.length > MAX_DIFF_CHARS - totalLength
    ) {
      continue;
    }

    selected.push(item.chunk);
    totalLength += item.chunk.length;
  }

  if (selected.length === 0) {
    return diff.slice(0, MAX_DIFF_CHARS);
  }

  return selected.join('\n\n').slice(0, MAX_DIFF_CHARS);
}

export function extractJson(content: string): unknown {
  const cleaned = content
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```(?:json)?/gi, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');

    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }

    throw new Error(
      'Модель повернула обрізаний або некоректний JSON.',
    );
  }
}

/**
 * pass/fail приймаються лише з дослівним доказом, який справді є
 * у наданому фрагменті; інакше вердикт знижується до unknown.
 */
export function hasVerifiableEvidence(
  result: CriterionVerdict,
  relevantDiff: string,
): boolean {
  const evidence = result.evidence.trim();

  return !(
    (result.verdict === 'pass' || result.verdict === 'fail') &&
    (evidence.length < 20 || !relevantDiff.includes(evidence))
  );
}
