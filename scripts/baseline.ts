
import {
  readFile,
  writeFile,
  appendFile,
  mkdir,
} from 'node:fs/promises';

import { MODELS } from '../src/models';
import { messagesModel } from '../src/agent/adapters';

interface GoldenQuery {
  id: string;
  query: string;
}

const MODEL = 'qwen3:4b-instruct-2507-q4_K_M';
const BASE_URL = MODELS.local.baseUrl ?? 'http://localhost:11434';
const OUTPUT = 'data/baseline/results.jsonl';
const MAX_TOKENS = 120;
const TIMEOUT_MS = 180_000;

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

async function main(): Promise<void> {
  const raw = await readFile(
    'docs/lab2/golden/queries.jsonl',
    'utf8',
  );

  const queries: GoldenQuery[] = raw
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as GoldenQuery);

  if (queries.length === 0) {
    throw new Error('Еталонний набір запитів порожній.');
  }

  await mkdir('data/baseline', { recursive: true });

  const metadata = {
    date: new Date().toISOString(),
    model: MODEL,
    provider: 'Ollama local',
    endpoint: `${BASE_URL}/v1/messages`,
    apiCost: 0,
    currency: 'USD',
    maxTokens: MAX_TOKENS,
    temperature: 'not explicitly set; adapter default',
    timeoutMs: TIMEOUT_MS,
    systemPrompt: SYSTEM_PROMPT,
    queryCount: queries.length,
    command: 'npx tsx scripts/baseline.ts',
    output: OUTPUT,
  };

  await writeFile(
    'data/baseline/metadata.json',
    JSON.stringify(metadata, null, 2) + '\n',
    'utf8',
  );

  await writeFile(OUTPUT, '', 'utf8');

  let successful = 0;
  let failed = 0;

  for (const item of queries) {
    const started = Date.now();

    try {
      const turn = await model(
        SYSTEM_PROMPT,
        [{ role: 'user', text: item.query }],
        [],
      );

      const result = {
        id: item.id,
        query: item.query,
        answer: turn.text,
        usage: turn.usage,
        latencyMs: Date.now() - started,
        model: MODEL,
        status: 'success',
      };

      await appendFile(
        OUTPUT,
        JSON.stringify(result) + '\n',
        'utf8',
      );

      successful++;
      console.log(`${item.id}: ${result.latencyMs} ms`);
    } catch (error) {
      const result = {
        id: item.id,
        query: item.query,
        error:
          error instanceof Error
            ? error.message
            : String(error),
        latencyMs: Date.now() - started,
        model: MODEL,
        status: 'failed',
      };

      await appendFile(
        OUTPUT,
        JSON.stringify(result) + '\n',
        'utf8',
      );

      failed++;
      console.log(`${item.id}: ПОМИЛКА — ${result.error}`);
    }
  }

  console.log(
    `Baseline завершено. Успішно: ${successful}, помилок: ${failed}.`,
  );

  console.log(`Результати: ${OUTPUT}`);
  console.log('Метадані: data/baseline/metadata.json');

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error('Помилка baseline:', error);
  process.exitCode = 1;
});
