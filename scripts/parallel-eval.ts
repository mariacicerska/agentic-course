/**
 * Вимір паралельності (крок 07). ХОДИТЬ У МЕРЕЖУ до локальної Ollama:
 *
 *   npx tsx scripts/parallel-eval.ts 1        «до»: послідовно
 *   npx tsx scripts/parallel-eval.ts 4        «після»: чотири гілки
 *   npx tsx scripts/parallel-eval.ts --all    усі ширини 1, 2, 4, 8
 *   npx tsx scripts/parallel-eval.ts --summary
 *
 * Паралелиться ЧИТАННЯ (запити набору). Запис однопотоковий: гілки повертають
 * результат у пам'ять, у файл пише головний потік один раз після пулу.
 *
 * Гілка відповіді йде в нативний Ollama /api/chat, щоб зберегти лічильники
 * total_duration, load_duration, prompt_eval_count, prompt_eval_duration,
 * eval_count, eval_duration. Модель, системна інструкція й ліміт ті самі,
 * що в src/rag/answer.ts; відрізняється лише HTTP-обгортка.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';

import { nsToMs, runLogged, runPool, type Budget } from '../src/parallel/pool';
import { buildUserPrompt, SYSTEM_PROMPT } from '../src/rag/answer';
import { extractCitationIds } from '../src/rag/cite';
import { ollamaEmbedder } from '../src/rag/embed';
import { search, type SearchDeps } from '../src/rag/search';
import { loadIndex } from '../src/rag/store';

interface Entry {
  id: string;
  query: string;
  must_cite: string[];
}

interface OllamaChatResponse {
  message?: { content?: string };
  total_duration?: number;
  load_duration?: number;
  prompt_eval_count?: number;
  prompt_eval_duration?: number;
  eval_count?: number;
  eval_duration?: number;
}

interface BranchResult {
  id: string;
  status: 'success' | 'refused' | 'failed';
  ms: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  answerChars: number;
  citations: string[];
  totalDurationMs: number | null;
  loadDurationMs: number | null;
  promptEvalCount: number | null;
  promptEvalDurationMs: number | null;
  evalCount: number | null;
  evalDurationMs: number | null;
  error: string | null;
}

interface RunSummary {
  width: number;
  runAt: string;
  budget: Budget;
  k: number;
  workload: number;
  wallMs: number;
  sumBranchMs: number;
  sumModelMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  done: number;
  refused: number;
  failed: number;
  stoppedEarly: boolean;
  ollama: {
    totalDurationMs: number;
    loadDurationMs: number;
    promptEvalCount: number;
    promptEvalDurationMs: number;
    evalCount: number;
    evalDurationMs: number;
  };
}

const OLLAMA_URL =
  process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434';
const MODEL = 'qwen3:4b-instruct-2507-q4_K_M';
const K = 5;
const MAX_TOKENS = 120;
const TIMEOUT_MS = 180_000;
const WIDTHS = [1, 2, 4, 8] as const;
const RUNS_DIR = 'docs/lab2/parallel-runs';
const COMBINED = 'docs/lab2/parallel-run.json';

/** БЮДЖЕТ. Записано в docs/lab2/budget.md ДО запуску. */
export const BUDGET: Budget = {
  maxBranches: 8,
  maxTokens: 200_000,
  maxWallMs: 25 * 60_000,
};

async function readEntries(): Promise<Entry[]> {
  const raw = await readFile('docs/lab2/golden/queries.jsonl', 'utf8');

  return raw
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as Entry);
}

async function ollamaChat(prompt: string): Promise<OllamaChatResponse> {
  const response = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    body: JSON.stringify({
      model: MODEL,
      stream: false,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: prompt },
      ],
      options: { num_predict: MAX_TOKENS },
    }),
  });

  if (!response.ok) {
    throw new Error(
      `Ollama HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`,
    );
  }

  return (await response.json()) as OllamaChatResponse;
}

async function runBranch(
  entry: Entry,
  deps: SearchDeps,
): Promise<BranchResult> {
  const started = performance.now();
  const outcome = await search(entry.query, K, deps);

  if (outcome.refusal.refuse) {
    return {
      id: entry.id,
      status: 'refused',
      ms: Math.round(performance.now() - started),
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      answerChars: 0,
      citations: [],
      totalDurationMs: null,
      loadDurationMs: null,
      promptEvalCount: null,
      promptEvalDurationMs: null,
      evalCount: null,
      evalDurationMs: null,
      error: null,
    };
  }

  const response = await ollamaChat(
    buildUserPrompt(entry.query, outcome.hits),
  );
  const text = response.message?.content ?? '';
  const inputTokens = response.prompt_eval_count ?? 0;
  const outputTokens = response.eval_count ?? 0;

  return {
    id: entry.id,
    status: 'success',
    ms: Math.round(performance.now() - started),
    inputTokens,
    outputTokens,
    costUsd: 0,
    answerChars: text.length,
    citations: extractCitationIds(text),
    totalDurationMs: nsToMs(response.total_duration),
    loadDurationMs: nsToMs(response.load_duration),
    promptEvalCount: response.prompt_eval_count ?? null,
    promptEvalDurationMs: nsToMs(response.prompt_eval_duration),
    evalCount: response.eval_count ?? null,
    evalDurationMs: nsToMs(response.eval_duration),
    error: null,
  };
}

function sum(
  values: readonly (number | null)[],
): number {
  return values.reduce<number>(
    (total, value) => total + (value ?? 0),
    0,
  );
}

async function updateCombined(summary: RunSummary): Promise<void> {
  let combined: {
    updatedAt: string;
    k: number;
    budget: Budget;
    runs: Record<string, RunSummary>;
  } = {
    updatedAt: new Date().toISOString(),
    k: K,
    budget: BUDGET,
    runs: {},
  };

  try {
    combined = JSON.parse(await readFile(COMBINED, 'utf8')) as typeof combined;
  } catch {
    // першого разу файлу немає
  }

  combined.updatedAt = new Date().toISOString();
  combined.runs[String(summary.width)] = summary;

  await writeFile(
    COMBINED,
    `${JSON.stringify(combined, null, 2)}\n`,
    'utf8',
  );
}

async function run(width: number): Promise<void> {
  if (!WIDTHS.includes(width as (typeof WIDTHS)[number])) {
    throw new Error('Ширина має бути 1, 2, 4 або 8');
  }

  const entries = await readEntries();
  const budget: Budget = { ...BUDGET, maxBranches: width };
  let spent = 0;

  // Індекс і ембедер — один раз на прогін: search() без deps перечитував
  // індекс на кожну гілку.
  const embedder = ollamaEmbedder();
  const index = await loadIndex('data/index.json', embedder);
  const deps: SearchDeps = { index, embedder };

  const tasks = entries.map(
    (entry) => async (): Promise<BranchResult> =>
      runLogged(`[width ${width}] ${entry.id}`, async () => {
        const result = await runBranch(entry, deps);
        spent += result.inputTokens + result.outputTokens;
        return result;
      }),
  );

  const { results, stoppedEarly, wallMs } = await runPool(
    tasks,
    budget,
    () => spent,
  );

  const branches = results.filter(
    (result): result is BranchResult =>
      result !== undefined && !(result instanceof Error),
  );
  const failed = results.filter(
    (result): result is Error => result instanceof Error,
  );
  const success = branches.filter(
    (branch) => branch.status === 'success',
  );
  const refused = branches.filter(
    (branch) => branch.status === 'refused',
  );

  const summary: RunSummary = {
    width,
    runAt: new Date().toISOString(),
    budget,
    k: K,
    workload: entries.length,
    wallMs,
    sumBranchMs: sum(branches.map((branch) => branch.ms)),
    sumModelMs: sum(success.map((branch) => branch.ms)),
    inputTokens: sum(success.map((branch) => branch.inputTokens)),
    outputTokens: sum(success.map((branch) => branch.outputTokens)),
    costUsd: 0,
    done: success.length,
    refused: refused.length,
    failed: failed.length,
    stoppedEarly,
    ollama: {
      totalDurationMs: sum(
        success.map((branch) => branch.totalDurationMs),
      ),
      loadDurationMs: sum(
        success.map((branch) => branch.loadDurationMs),
      ),
      promptEvalCount: sum(
        success.map((branch) => branch.promptEvalCount),
      ),
      promptEvalDurationMs: sum(
        success.map((branch) => branch.promptEvalDurationMs),
      ),
      evalCount: sum(success.map((branch) => branch.evalCount)),
      evalDurationMs: sum(
        success.map((branch) => branch.evalDurationMs),
      ),
    },
  };

  await mkdir(RUNS_DIR, { recursive: true });
  await writeFile(
    `${RUNS_DIR}/width-${width}.json`,
    `${JSON.stringify(
      {
        ...summary,
        branches,
        failedBranches: failed.map((error) => error.message),
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  await updateCombined(summary);

  console.log({
    width,
    wallMs,
    sumBranchMs: summary.sumBranchMs,
    sumModelMs: summary.sumModelMs,
    inputTokens: summary.inputTokens,
    outputTokens: summary.outputTokens,
    done: summary.done,
    refused: summary.refused,
    failed: summary.failed,
    stoppedEarly,
    ollamaTotalDurationMs: summary.ollama.totalDurationMs,
  });
}

async function summary(): Promise<void> {
  const runs: RunSummary[] = [];

  for (const width of WIDTHS) {
    try {
      runs.push(
        JSON.parse(
          await readFile(`${RUNS_DIR}/width-${width}.json`, 'utf8'),
        ) as RunSummary,
      );
    } catch {
      // цього режиму ще не запускали
    }
  }

  if (runs.length === 0) {
    console.log('Ще немає жодного прогону в docs/lab2/parallel-runs/.');
    return;
  }

  const base = runs.find((runItem) => runItem.width === 1);

  console.log(
    '| ширина | wallMs | sumBranchMs | sumModelMs | прискорення | токени in/out | $ | done/refused/failed | stoppedEarly |',
  );
  console.log('|---|---|---|---|---|---|---|---|---|');

  for (const runItem of runs) {
    const speedup = base
      ? (base.wallMs / runItem.wallMs).toFixed(2)
      : '—';

    console.log(
      `| ${runItem.width} | ${runItem.wallMs} | ${runItem.sumBranchMs} | ${runItem.sumModelMs} | ${speedup}× | ${runItem.inputTokens}/${runItem.outputTokens} | ${runItem.costUsd} | ${runItem.done}/${runItem.refused}/${runItem.failed} | ${runItem.stoppedEarly} |`,
    );
  }

  if (base) {
    console.log('');
    console.log(
      `sumModelMs / wallMs для ширини 1: ${(base.sumModelMs / base.wallMs).toFixed(2)}`,
    );

    for (const runItem of runs.filter((item) => item.width !== 1)) {
      console.log(
        `sumModelMs / wallMs для ширини ${runItem.width}: ${(runItem.sumModelMs / runItem.wallMs).toFixed(2)}`,
      );
    }

    console.log(
      'Якщо відношення близьке до 1 або більше — запити перекриваються; якщо близьке до 1 лише для ширини 1, а для ширших не росте — Ollama серіалізує чергу.',
    );
  }
}

const argument = process.argv[2] ?? '1';

if (argument === '--summary') {
  summary().catch((error: unknown) => {
    console.error('Помилка підсумку:', error);
    process.exitCode = 1;
  });
} else if (argument === '--all') {
  (async () => {
    for (const width of WIDTHS) {
      await run(width);
    }
  })().catch((error: unknown) => {
    console.error('Помилка виміру:', error);
    process.exitCode = 1;
  });
} else {
  run(Number(argument)).catch((error: unknown) => {
    console.error('Помилка виміру:', error);
    process.exitCode = 1;
  });
}
