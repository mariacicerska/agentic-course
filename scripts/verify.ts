import { readFile, readdir } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import {
  criterionVerdict,
  isBlocked,
  type CriterionVerdict,
} from '../src/verify/schema';

type Criterion = {
  id: string;
  description: string;
};

type OllamaResponse = {
  message?: {
    content?: string;
  };
};

const BASE_URL =
  process.env.VERIFY_OLLAMA_BASE_URL ??
  'http://127.0.0.1:11434';

const MODEL =
  process.env.VERIFY_OLLAMA_MODEL ?? 'llama3.2:3b';

const MAX_DIFF_CHARS = 11000;
const DIFF_CHUNK_LINES = 100;
const REQUEST_TIMEOUT_MS = 180_000;

const DIFF_PATHS = [
  'app',
  'src',
  'tests',
  'scripts',
  'docs',
  'package.json',
  'README.md',
  'data',
  '.opencode',
];

async function loadChanges(): Promise<string> {
  const inputPath = resolve(
    process.argv[2] ?? 'docs/lab2/verify-input.diff',
  );

  try {
    const content = await readFile(inputPath, 'utf8');

    if (content.trim()) {
      return content;
    }

    console.log('Файл diff порожній. Формую зміни з Git.');
  } catch {
    console.log('Файл diff не знайдено. Формую зміни з Git.');
  }

  const { execFileSync } = await import('node:child_process');

  const options = {
    encoding: 'utf8' as const,
    maxBuffer: 20 * 1024 * 1024,
  };

  let committedDiff = '';

  try {
    committedDiff = execFileSync(
      'git',
      [
        '--no-pager',
        'diff',
        '--no-ext-diff',
        '--no-color',
        'main...HEAD',
        '--',
        ...DIFF_PATHS,
      ],
      options,
    );
  } catch {
    console.log(
      'Не вдалося отримати diff від main. Використовую зміни від HEAD.',
    );
  }

  const workingDiff = execFileSync(
    'git',
    [
      '--no-pager',
      'diff',
      '--no-ext-diff',
      '--no-color',
      'HEAD',
      '--',
      ...DIFF_PATHS,
    ],
    options,
  );

  return [committedDiff, workingDiff]
    .filter((part) => part.trim().length > 0)
    .join('\n');
}

function parseCriteria(markdown: string): Criterion[] {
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

function checkDiffForSecrets(diff: string): void {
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

async function countHtmlDocuments(
  directory: string,
): Promise<string[]> {
  const entries = await readdir(directory, {
    withFileTypes: true,
  });

  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = resolve(directory, entry.name);

    if (entry.isDirectory()) {
      files.push(...(await countHtmlDocuments(fullPath)));
    } else if (
      entry.isFile() &&
      entry.name.toLowerCase().endsWith('.html')
    ) {
      files.push(fullPath);
    }
  }

  return files.sort();
}

async function checkWorkspaceCriterion(
  criterion: Criterion,
): Promise<CriterionVerdict | null> {
  const isCorpusCriterion =
    /корпус|щонайменше\s*10|10\s+документ|documents/i.test(
      criterion.description,
    );

  if (!isCorpusCriterion) return null;

  const corpusPath = resolve('data/python-docs');
  const documents = await countHtmlDocuments(corpusPath);

  const evidence = documents
    .map((file) => relative(process.cwd(), file))
    .join('\n');

  if (documents.length >= 10) {
    return {
      id: criterion.id,
      verdict: 'pass',
      reason: `У локальному корпусі знайдено ${documents.length} HTML-документів.`,
      evidence: `${documents.length} HTML-документів у data/python-docs:\n${evidence}`,
    };
  }

  return {
    id: criterion.id,
    verdict: 'fail',
    reason: `У локальному корпусі знайдено лише ${documents.length} HTML-документів замість необхідних 10.`,
    evidence: `Фактична кількість HTML-документів: ${documents.length}.\n${evidence}`,
  };
}

function getCriterionKeywords(criterion: Criterion): string[] {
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

function splitDiffIntoChunks(section: string): string[] {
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

function selectRelevantDiff(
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

function extractJson(content: string): unknown {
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

async function checkOllama(): Promise<void> {
  let response: Response;

  try {
    response = await fetch(`${BASE_URL}/api/tags`, {
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error(
      `Не вдалося підключитися до Ollama: ${BASE_URL}. Перевір, чи запущений сервер.`,
    );
  }

  if (!response.ok) {
    throw new Error(`Ollama недоступна: HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    models?: Array<{ name: string }>;
  };

  const available = data.models?.some(
    (item) =>
      item.name === MODEL ||
      item.name.startsWith(`${MODEL}:`),
  );

  if (!available) {
    throw new Error(
      `Модель ${MODEL} не знайдена в Ollama. Виконай ollama list.`,
    );
  }
}

async function askModel(
  criterion: Criterion,
  diff: string,
): Promise<CriterionVerdict> {
  const relevantDiff = selectRelevantDiff(criterion, diff);

  const outputSchema = {
    type: 'object',
    properties: {
      id: {
        type: 'string',
        enum: [criterion.id],
      },
      verdict: {
        type: 'string',
        enum: ['pass', 'fail', 'unknown'],
      },
      reason: {
        type: 'string',
      },
      evidence: {
        type: 'string',
      },
    },
    required: ['id', 'verdict', 'reason', 'evidence'],
    additionalProperties: false,
  };

  const prompt = `
Ти незалежний аудитор програмного забезпечення.
Перевір лише один критерій приймання.

ID: ${criterion.id}
Критерій: ${criterion.description}

Докази з робочого середовища та зміни:
${relevantDiff}

Правила:
- pass: є конкретний доказ виконання критерію.
- fail: є конкретний доказ невиконання критерію.
- unknown: доказів недостатньо.
- Не вигадуй файли, функції, тести або результати.
- Для pass і fail evidence має бути дослівним фрагментом наданих доказів.
- Не використовуй формулювання самого критерію як доказ.
- Якщо не можеш навести точний доказ, обери unknown.
- reason: коротке пояснення українською.
- evidence: дослівний фрагмент або пояснення, яких доказів бракує.
- Поверни лише JSON із полями id, verdict, reason, evidence.
`;

  let lastError = 'Невідома помилка';

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(`${BASE_URL}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        body: JSON.stringify({
          model: MODEL,
          stream: false,
          keep_alive: '10m',
          format: outputSchema,
          options: {
            temperature: 0,
            num_ctx: 4096,
            num_predict: 700,
          },
          messages: [
            {
              role: 'system',
              content:
                'Ти незалежний аудитор. Повертаєш лише один короткий JSON-об’єкт за заданою схемою. Не додавай пояснень поза JSON.',
            },
            {
              role: 'user',
              content: prompt,
            },
          ],
        }),
      });

      if (!response.ok) {
        throw new Error(`Ollama HTTP ${response.status}`);
      }

      const data = (await response.json()) as OllamaResponse;
      const content = data.message?.content;

      if (!content) {
        throw new Error('Порожня відповідь моделі.');
      }

      const parsed = extractJson(content);
      const validated = criterionVerdict.safeParse(parsed);

      if (!validated.success) {
        throw new Error(
          `JSON не відповідає схемі: ${validated.error.message}`,
        );
      }

      if (validated.data.id !== criterion.id) {
        throw new Error(
          `Неправильний ID критерію: ${validated.data.id}`,
        );
      }

      const result = validated.data;
      const evidence = result.evidence.trim();

      if (
        (result.verdict === 'pass' || result.verdict === 'fail') &&
        (evidence.length < 20 || !relevantDiff.includes(evidence))
      ) {
        return {
          ...result,
          verdict: 'unknown',
          reason:
            'Не надано перевірюваного дослівного доказу з матеріалів перевірки.',
          evidence:
            'Недостатньо підтверджених доказів у вибраному фрагменті.',
        };
      }

      return result;
    } catch (error) {
      lastError =
        error instanceof Error ? error.message : String(error);

      if (attempt < 3) {
        console.log(
          `Критерій ${criterion.id}: повторна спроба ${attempt + 1}/3.`,
        );
      }
    }
  }

  throw new Error(
    `Не вдалося перевірити критерій ${criterion.id}: ${lastError}`,
  );
}

async function main(): Promise<void> {
  const [spec, diff] = await Promise.all([
    readFile(resolve('docs/lab2/spec.md'), 'utf8'),
    loadChanges(),
  ]);

  if (!diff.trim()) {
    throw new Error(
      'Немає матеріалів для перевірки. Git diff порожній.',
    );
  }

  checkDiffForSecrets(diff);

  const criteria = parseCriteria(spec);

  if (criteria.length === 0) {
    throw new Error(
      'Не вдалося прочитати критерії з docs/lab2/spec.md.',
    );
  }

  await checkOllama();

  console.log(`Модель: ${MODEL}`);
  console.log(`Критеріїв: ${criteria.length}`);
  console.log('Паралельних запитів: 1');
  console.log('Починаю перевірку...\n');

  const results: CriterionVerdict[] = [];

  for (const criterion of criteria) {
    console.log(`Перевіряю ${criterion.id}...`);

    const workspaceResult =
      await checkWorkspaceCriterion(criterion);

    const result =
      workspaceResult ??
      (await askModel(criterion, diff));

    results.push(result);

    console.log(
      `${result.id}: ${result.verdict} — ${result.reason}`,
    );
  }

  console.log('\nРЕЗУЛЬТАТИ ПЕРЕВІРКИ');
  console.log('| Критерій | Вердикт | Пояснення |');
  console.log('|---|---|---|');

  for (const result of results) {
    console.log(
      `| ${result.id} | ${result.verdict} | ${result.reason.replace(/\|/g, '\\|')} |`,
    );
  }

  const blocked = isBlocked({ results });

  console.log(
    blocked
      ? '\nПеревірка не пройдена: є критерії зі статусом fail.'
      : '\nПеревірка завершена: критеріїв зі статусом fail немає.',
  );

  if (blocked) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(
    'Помилка перевірки:',
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
});