
/**
 * Прогін еталонного набору через готову систему (крок 06).
 *
 *   npx tsx scripts/eval-run.ts docs/lab2/golden/queries.jsonl
 *       ХОДИТЬ У МЕРЕЖУ. Проганяє запити, рахує метрики пошуку, пише
 *       docs/lab2/eval-run.json з порожніми verdict і baselineVerdict.
 *       Додатково записує trace та generation у Langfuse.
 *
 *   npx tsx scripts/eval-run.ts --summary docs/lab2/eval-run.json
 *       БЕЗ МЕРЕЖІ. Читає заповнені вердикти й друкує рядки для eval-report.md.
 */

import { readFileSync } from 'node:fs';
import {
  mkdir,
  readFile,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';

import { messagesModel } from '../src/agent/adapters';
import { MODELS } from '../src/models';
import {
  mean,
  proportionCI95,
  recallAtK,
  reciprocalRank,
  transitions,
  type Hit,
  type Verdict,
} from '../src/metrics';
import { formatContext } from '../src/rag/answer';
import { extractCitationIds } from '../src/rag/cite';
import { search } from '../src/rag/search';

const require = createRequire(import.meta.url);
const { loadEnvConfig } = require('@next/env') as typeof import('@next/env');

interface GoldenQuery {
  id: string;
  query: string;
  expected: string | string[];
  must_cite: string[];
  tags: string[];
}

interface Row {
  id: string;
  tags: string[];
  must_cite: string[];
  hits: Hit[];
  recallAtK: number | null;
  reciprocalRank: number | null;
  answer: string;
  citedDocs: string[];
  citationIds: string[];
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  status: 'success' | 'refused' | 'failed';
  error: string | null;
  verdict: Verdict | null;
  baselineVerdict: Verdict | null;
  citationCorrect: boolean | null;
}

const MODEL = 'qwen3:4b-instruct-2507-q4_K_M';
const BASE_URL = MODELS.local.baseUrl ?? 'http://localhost:11434';
const OUTPUT = process.env.EVAL_OUTPUT ?? 'docs/lab2/eval-run.json';
const MAX_TOKENS = 120;
const TIMEOUT_MS = 180_000;
const K = 5;

const SYSTEM_PROMPT = `/no_think
Ти — помічник із програмування на Python.
Відповідай українською мовою.
Якщо не знаєш відповіді або запит не стосується Python,
чесно повідом про це. Не вигадуй інформацію.`;

const model = messagesModel({
  url: `${BASE_URL}/v1/messages`,
  model: MODEL,
  maxTokens: MAX_TOKENS,
  timeoutMs: TIMEOUT_MS,
});

async function readQueries(file: string): Promise<GoldenQuery[]> {
  const raw = await readFile(file, 'utf8');

  return raw
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as GoldenQuery);
}

async function run(
  file: string,
  tracing: typeof import('@langfuse/tracing'),
): Promise<void> {
  const queries = await readQueries(file);

  if (queries.length === 0) {
    throw new Error('Еталонний набір запитів порожній.');
  }

  const rows: Row[] = [];

  await tracing.startActiveObservation('lab2-evaluation', async (trace) => {
    trace.update({
      input: {
        dataset: file,
        model: MODEL,
        queryCount: queries.length,
      },
      metadata: {
        step: '06',
        provider: 'ollama',
        topK: K,
      },
    });

    for (const item of queries) {
      const started = Date.now();
      const outcome = await search(item.query, K);
      const hits: Hit[] = outcome.hits.map((hit) => ({
        docId: hit.docId,
        chunkId: hit.chunkId,
      }));
      const answerable = item.must_cite.length > 0;

      let answer = '';
      let citedDocs: string[] = [];
      let citationIds: string[] = [];
      let inputTokens = 0;
      let outputTokens = 0;
      let status: Row['status'] = 'success';
      let error: string | null = null;

      if (outcome.refusal.refuse) {
        answer = 'У наданих документах немає інформації для відповіді.';
        status = 'refused';
      } else {
        const generation = tracing.startObservation(
          'ollama-generation',
          {
            model: MODEL,
            input: [
              { role: 'system', content: SYSTEM_PROMPT },
              {
                role: 'user',
                content: `Фрагменти документації:\n\n${formatContext(outcome.hits)}\n\nПитання: ${item.query}`,
              },
            ],
            modelParameters: {
              maxTokens: MAX_TOKENS,
            },
            metadata: {
              provider: 'ollama',
              queryId: item.id,
            },
          },
          { asType: 'generation' },
        );

        try {
          const turn = await model(
            SYSTEM_PROMPT,
            [
              {
                role: 'user',
                text: `Фрагменти документації:\n\n${formatContext(outcome.hits)}\n\nПитання: ${item.query}`,
              },
            ],
            [],
          );

          answer = turn.text;
          citationIds = extractCitationIds(turn.text);
          citedDocs = [
            ...new Set(citationIds.map((id) => id.split('#')[0]!)),
          ];
          inputTokens = turn.usage.inputTokens ?? 0;
          outputTokens = turn.usage.outputTokens ?? 0;

          generation.update({
            output: { content: turn.text },
            usageDetails: {
              input: inputTokens,
              output: outputTokens,
              total: inputTokens + outputTokens,
            },
            costDetails: {
              input: 0,
              output: 0,
              total: 0,
            },
          });
          generation.end();
        } catch (caught) {
          status = 'failed';
          error = caught instanceof Error ? caught.message : String(caught);

          generation.update({
            level: 'ERROR',
            statusMessage: error,
          });
          generation.end();
        }
      }

      const row: Row = {
        id: item.id,
        tags: item.tags,
        must_cite: item.must_cite,
        hits,
        recallAtK: answerable
          ? recallAtK(hits, item.must_cite, K)
          : null,
        reciprocalRank: answerable
          ? reciprocalRank(hits, item.must_cite, K)
          : null,
        answer,
        citedDocs,
        citationIds,
        inputTokens,
        outputTokens,
        latencyMs: Date.now() - started,
        status,
        error,
        verdict: null,
        baselineVerdict: null,
        citationCorrect: null,
      };

      rows.push(row);
      console.log(
        `${item.id}  recall@${K}=${row.recallAtK ?? '—'}  rr=${row.reciprocalRank ?? '—'}  status=${status}  ${row.latencyMs} ms`,
      );
    }

    await mkdir('docs/lab2', { recursive: true });
    await writeFile(
      OUTPUT,
      `${JSON.stringify(
        {
          runAt: new Date().toISOString(),
          k: K,
          setFile: file,
          model: MODEL,
          rows,
        },
        null,
        2,
      )}\n`,
      'utf8',
    );

    trace.update({
      output: {
        queryCount: rows.length,
        model: MODEL,
        resultFile: OUTPUT,
        totalInputTokens: rows.reduce(
          (sum, row) => sum + row.inputTokens,
          0,
        ),
        totalOutputTokens: rows.reduce(
          (sum, row) => sum + row.outputTokens,
          0,
        ),
      },
    });
  });

  console.log(
    `\nЗаписано ${OUTPUT}. Далі: поставте verdict, baselineVerdict і citationCorrect рукою, потім --summary.`,
  );
}

function summary(file: string): void {
  const data = JSON.parse(readFileSync(file, 'utf8')) as {
    k: number;
    rows: Row[];
  };
  const answerable = data.rows.filter((row) => row.must_cite.length > 0);
  const recall = mean(answerable.map((row) => row.recallAtK ?? 0));
  const mrr = mean(answerable.map((row) => row.reciprocalRank ?? 0));

  console.log(`| recall@${data.k} | ${recall.toFixed(2)} |`);
  console.log(`| MRR@${data.k} | ${mrr.toFixed(2)} |`);

  const graded = answerable.filter((row) => row.verdict !== null);

  if (graded.length !== answerable.length) {
    console.error(
      `\n× не поставлено вердикт у ${answerable.length - graded.length} рядках — підсумок точності був би неповним.`,
    );
    process.exitCode = 1;
    return;
  }

  const correct = graded.filter((row) => row.verdict === 'correct').length;
  const interval = proportionCI95(correct, graded.length);
  const cited = graded.filter((row) => row.citationCorrect === true).length;

  console.log(
    `| Точність (correct / ${graded.length} відповідних) | ${((100 * correct) / graded.length).toFixed(0)}% |`,
  );
  console.log(
    `| Частка відповідей із правильною цитатою | ${((100 * cited) / graded.length).toFixed(0)}% |`,
  );
  console.log(
    `\nІнтервал точності (нормальне наближення, n=${graded.length}, ОБЧИСЛЕНО): ${(100 * interval.p).toFixed(0)}% ± ${(100 * interval.halfWidth).toFixed(0)} п. п.`,
  );

  const before = Object.fromEntries(
    data.rows
      .filter((row) => row.baselineVerdict)
      .map((row) => [row.id, row.baselineVerdict!]),
  );
  const after = Object.fromEntries(
    data.rows
      .filter((row) => row.verdict)
      .map((row) => [row.id, row.verdict!]),
  );

  console.log('\n| було | стало | скільки | запити |');
  console.log('|---|---|---|---|');

  for (const transition of transitions(before, after)) {
    console.log(
      `| ${transition.from} | ${transition.to} | ${transition.ids.length} | ${transition.ids.join(', ')} |`,
    );
  }
}

async function main(): Promise<void> {
  const [first, second] = process.argv.slice(2);

  if (first === '--summary') {
    summary(second ?? OUTPUT);
    return;
  }

  loadEnvConfig(process.cwd());

  const publicKey = process.env.LANGFUSE_PUBLIC_KEY;
  const secretKey = process.env.LANGFUSE_SECRET_KEY;
  const baseUrl = process.env.LANGFUSE_BASE_URL ?? 'https://cloud.langfuse.com';

  if (!publicKey || !secretKey) {
    throw new Error(
      'Не налаштовані LANGFUSE_PUBLIC_KEY або LANGFUSE_SECRET_KEY у .env.local.',
    );
  }

  const [{ NodeSDK }, { LangfuseSpanProcessor }, tracing] =
    await Promise.all([
      import('@opentelemetry/sdk-node'),
      import('@langfuse/otel'),
      import('@langfuse/tracing'),
    ]);

  const processor = new LangfuseSpanProcessor({
    publicKey,
    secretKey,
    baseUrl,
    exportMode: 'immediate',
  });

  const sdk = new NodeSDK({
    spanProcessors: [processor],
  });

  sdk.start();

  try {
    await run(first ?? 'docs/lab2/golden/queries.jsonl', tracing);
    await processor.forceFlush();
  } finally {
    await sdk.shutdown();
  }
}

main().catch((error: unknown) => {
  console.error('Помилка eval-run:', error);
  process.exitCode = 1;
});
