
/**
 * Вимірювання власного агентного циклу на задачі /api/health.
 *
 * Запуск:
 * npx tsx --env-file=.env.local scripts/measure-loop.ts ollama-messages 10
 * npx tsx --env-file=.env.local scripts/measure-loop.ts ollama-chat 1
 * npx tsx --env-file=.env.local scripts/measure-loop.ts gemini 1
 */

import { z } from 'zod';

import {
  chatCompletionsModel,
  messagesModel,
} from '../src/agent/adapters';
import { runAgentLoop, type Model } from '../src/agent/agent-loop';
import { createTools, jsonlLogger } from '../src/agent/tools';
import { priceUsd, type Usage } from '../src/cost';
import { CATALOG, MODELS, type ModelSpec } from '../src/models';

const Proposal = z.object({
  summary: z.string().min(1),
  files: z.array(
    z.object({
      path: z.literal('app/api/health/route.ts'),
      content: z.string().min(1),
    }).strict(),
  ).length(1),
}).strict();

const SYSTEM = `Ти — автономний агент розробки TypeScript/Next.js проєкту.

Твоє завдання — дослідити наявну реалізацію GET /api/health і запропонувати повний вміст файлу app/api/health/route.ts.

Правила:
1. Спочатку виклич list_files для кореня репозиторію.
2. Прочитай src/health.ts.
3. Прочитай app/api/health/route.ts.
4. Не вигадуй файлів, тестів або вимог, яких немає в репозиторії.
5. Не змінюй контракт HealthResponse.
6. Не повертай src/health.ts або будь-який інший файл.
7. Поверни рівно один файл із шляхом app/api/health/route.ts.
8. Вміст має бути повним TypeScript-кодом.
9. Після читання файлів поверни тільки JSON без Markdown-блоків.

Формат відповіді:
{
  "summary": "Короткий опис рішення",
  "files": [
    {
      "path": "app/api/health/route.ts",
      "content": "Повний вміст файлу"
    }
  ]
}`;

const TASK = `Досліди реалізацію GET /api/health.

Прочитай src/health.ts і app/api/health/route.ts.
На основі фактичного контракту та поточної реалізації запропонуй повний вміст app/api/health/route.ts.

Поверни тільки один файл із точним шляхом app/api/health/route.ts.
Не повертай інші файли.`;

interface SelectedModel {
  readonly model: Model;
  readonly provider: string;
  readonly api: string;
  readonly spec: ModelSpec;
}

function pick(kind: string): SelectedModel {
  if (kind === 'gemini') {
    const key = process.env.GEMINI_API_KEY;

    if (!key) {
      throw new Error(
        'GEMINI_API_KEY порожній. Перевір .env.local у корені репозиторію.',
      );
    }

    const spec = CATALOG['gemini-3.8-flash'];

    return {
      model: chatCompletionsModel({
        url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
        model: spec.id,
        headers: {
          authorization: `Bearer ${key}`,
        },
        maxTokens: 1024,
        timeoutMs: 120_000,
      }),
      provider: 'gemini',
      api: 'chat-completions',
      spec,
    };
  }

  const spec = MODELS.local;

  if (!spec.baseUrl) {
    throw new Error('Для локальної моделі не задано baseUrl у models.ts');
  }

  if (kind === 'ollama-messages') {
    return {
      model: messagesModel({
        url: `${spec.baseUrl}/v1/messages`,
        model: spec.id,
        maxTokens: 1024,
        timeoutMs: 120_000,
      }),
      provider: 'ollama-messages',
      api: 'messages',
      spec,
    };
  }

  if (kind === 'ollama-chat') {
    return {
      model: chatCompletionsModel({
        url: `${spec.baseUrl}/v1/chat/completions`,
        model: spec.id,
        maxTokens: 1024,
        timeoutMs: 120_000,
      }),
      provider: 'ollama-chat',
      api: 'chat-completions',
      spec,
    };
  }

  throw new Error(
    `Невідомий провайдер: ${kind}. Доступні: ollama-messages, ollama-chat, gemini`,
  );
}

function formatRow(
  index: number,
  selected: SelectedModel,
  stop: string,
  steps: number,
  usage: Usage,
  elapsed: number,
  session: string,
): string {
  const estimatedCost = priceUsd(selected.spec, usage);

  return [
    `| ${index}`,
    selected.provider,
    selected.api,
    selected.spec.id,
    stop,
    steps,
    usage.inputTokens,
    usage.cachedTokens,
    usage.outputTokens,
    '0',
    estimatedCost.toFixed(6),
    elapsed,
    `${session} |`,
  ].join(' | ');
}

async function main(): Promise<void> {
  const kind = process.argv[2] ?? 'ollama-chat';
  const parsedRuns = Number.parseInt(process.argv[3] ?? '1', 10);
  const runs = Math.min(10, Math.max(1, parsedRuns || 1));

  const selected = pick(kind);

  console.log('Запуск скороченого агентного циклу...');
  console.log(`Провайдер: ${selected.provider}`);
  console.log(`Форма API: ${selected.api}`);
  console.log(`Модель: ${selected.spec.id}`);
  console.log(`Кількість прогонів: ${runs}`);
  console.log('');

  console.log(
    '| # | провайдер | форма API | модель | зупинка | кроки | вхідні | кешовані | вихідні | $ фактично | $ за прайсом | затримка, мс | session |',
  );
  console.log(
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  );

  let valid = 0;
  let completed = 0;
  let firstOutput: z.infer<typeof Proposal> | undefined;

  for (let i = 1; i <= runs; i++) {
    const session = `agent-loop-${kind}-${new Date()
      .toISOString()
      .replaceAll(':', '-')}`;

    console.log(`Виконується прогін ${i} з ${runs}...`);

    const started = Date.now();

    try {
      const result = await runAgentLoop({
        model: selected.model,
        tools: createTools(process.cwd()),
        system: SYSTEM,
        task: TASK,
        output: Proposal,
        maxSteps: 6,
        tokenBudget: 12_000,
        session,
        log: jsonlLogger('.agent-log/agent-loop.jsonl'),
      });

      const elapsed = Date.now() - started;

      if (result.stop === 'done') {
        completed++;
        valid++;

        if (firstOutput === undefined) {
          firstOutput = result.output;
        }
      }

      console.log(
        formatRow(
          i,
          selected,
          result.stop,
          result.steps,
          result.usage,
          elapsed,
          session,
        ),
      );
    } catch (error) {
      const elapsed = Date.now() - started;
      const message =
        error instanceof Error ? error.message : String(error);

      console.error(
        `Прогін ${i} перервано за ${elapsed} мс: ${message}`,
      );

      // Для хмарного провайдера не продовжуємо після помилки,
      // щоб не витрачати без потреби квоту.
      if (kind === 'gemini') {
        break;
      }
    }
  }

  console.log('');
  console.log(`Валідних структурованих виходів: ${valid} з ${runs}`);
  console.log(`Завершених прогонів: ${completed} з ${runs}`);

  if (firstOutput !== undefined) {
    console.log('');
    console.log('Результат агента:');
    console.log(JSON.stringify(firstOutput, null, 2));
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
