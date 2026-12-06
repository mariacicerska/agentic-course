
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ToolLoopAgent,
  tool,
  isStepCount,
  Output,
  generateText,
  type LanguageModel,
  type ModelMessage,
  type ToolApprovalResponse,
} from 'ai';

import { google } from '@ai-sdk/google';
import { createOllama } from 'ollama-ai-provider-v2';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { z } from 'zod';

import { CATALOG, MODELS } from '../models';

export interface FileOps {
  list(dir: string): Promise<string[]>;
  read(path: string): Promise<string>;
  write(path: string, content: string): Promise<void>;
}

function pickModel(): LanguageModel {
  const local = MODELS.local;

  if (process.env.LLM_PROVIDER === 'ollama') {
    return createOllama({
      baseURL: `${local.baseUrl}/api`,
    })(local.id) as LanguageModel;
  }

  if (process.env.LLM_PROVIDER === 'openai-compatible') {
    return createOpenAICompatible({
      name: 'ollama',
      baseURL: `${local.baseUrl}/v1`,
    })(local.id) as LanguageModel;
  }

  return google(CATALOG['gemini-3.8-flash'].id) as LanguageModel;
}

const Report = z.object({
  summary: z.string(),
  written: z.array(z.string()),
});

export function createAgent(
  model: LanguageModel,
  fs: FileOps,
  maxSteps = 5,
) {
  const loop = new ToolLoopAgent({
    model,
    instructions:
      'Ти файловий асистент. Якщо запис відхилено, не повторюй його.',
    tools: {
      list_files: tool({
        description:
          'Показати файли й теки за відносним шляхом. Для кореня використовуй ".".',
        inputSchema: z.object({
          path: z.string().default('.'),
        }).strict(),
        execute: async ({ path: dir }) => {
          const entries = await fs.list(dir);
          return entries.join('\n');
        },
      }),

      read_file: tool({
        description: 'Прочитати текстовий файл за відносним шляхом.',
        inputSchema: z.object({
          path: z.string().min(1),
        }).strict(),
        execute: async ({ path }) => fs.read(path),
      }),

      write_file: tool({
        description:
          'Створити або перезаписати текстовий файл. Ця дія потребує підтвердження користувача.',
        inputSchema: z.object({
          path: z.string().min(1),
          content: z.string(),
        }).strict(),
        execute: async ({ path, content }) => {
          await fs.write(path, content);
          return `Файл записано: ${path}`;
        },
      }),
    },
    toolApproval: {
      write_file: 'user-approval',
    },
    stopWhen: isStepCount(maxSteps),
  });

  return {
    model,
    generate: loop.generate.bind(loop),
  };
}

export type Ask = (
  toolName: string,
  input: unknown,
) => Promise<boolean>;

type Agent = ReturnType<typeof createAgent>;
type AgentResult = Awaited<ReturnType<Agent['generate']>>;

type FinalAgentResult = Omit<AgentResult, 'output'> & {
  output: z.infer<typeof Report>;
};

export interface AgentRunResult {
  final: FinalAgentResult;
  steps: AgentResult['steps'];
  usage: {
    inputTokens: number;
    outputTokens: number;
  };
}

function sumUsage(
  input1: number | null | undefined,
  output1: number | null | undefined,
  input2: number | null | undefined = 0,
  output2: number | null | undefined = 0,
  input3: number | null | undefined = 0,
  output3: number | null | undefined = 0,
): AgentRunResult['usage'] {
  return {
    inputTokens:
      (input1 ?? 0) +
      (input2 ?? 0) +
      (input3 ?? 0),
    outputTokens:
      (output1 ?? 0) +
      (output2 ?? 0) +
      (output3 ?? 0),
  };
}

export async function runWithApproval(
  agent: Agent,
  prompt: string,
  ask: Ask,
): Promise<AgentRunResult> {
  const messages: ModelMessage[] = [
    {
      role: 'user',
      content: prompt,
    },
  ];

  // Перший прохід агентного циклу.
  const first = await agent.generate({ messages });

  const approvals: ToolApprovalResponse[] = [];

  for (const part of first.content) {
    if (
      part.type === 'tool-approval-request' &&
      !part.isAutomatic
    ) {
      const approved = await ask(
        part.toolCall.toolName,
        part.toolCall.input,
      );

      approvals.push({
        type: 'tool-approval-response',
        approvalId: part.approvalId,
        approved,
      });
    }
  }

  let finalLoopResult = first;
  let steps = [...first.steps];

  let second: AgentResult | undefined;

  // Другий прохід після рішення користувача.
  if (approvals.length > 0) {
    second = await agent.generate({
      messages: [
        ...messages,
        ...first.responseMessages,
        {
          role: 'tool',
          content: approvals,
        },
      ],
    });

    finalLoopResult = second;
    steps = [...first.steps, ...second.steps];
  }

  // Окремий запит без інструментів для структурованого результату.
  const structured = await generateText({
    model: agent.model,
    output: Output.object({
      schema: Report,
    }),
    prompt: [
      `Завдання користувача: ${prompt}`,
      '',
      'Результати виконання агентного циклу:',
      JSON.stringify(
        steps.map((step) => step.content),
        null,
        2,
      ),
      '',
      'Сформуй короткий підсумок виконання.',
      'У written зазначай лише файли, запис яких підтверджено результатами інструментів.',
      'Не вважай відхилений запис успішним.',
    ].join('\n'),
  });

  const final = {
    ...finalLoopResult,
    output: structured.output,
  } as FinalAgentResult;

  return {
    final,
    steps,
    usage: sumUsage(
      first.usage.inputTokens,
      first.usage.outputTokens,
      second?.usage.inputTokens,
      second?.usage.outputTokens,
      structured.usage.inputTokens,
      structured.usage.outputTokens,
    ),
  };
}

/**
 * Захист файлових операцій:
 * - шляхи залишаються всередині репозиторію;
 * - агент не читає та не перезаписує .env-файли;
 * - службові теки не показуються в списку.
 */
function resolveInside(root: string, relative: string): string {
  const absolute = path.resolve(root, relative);
  const relativeResolved = path.relative(root, absolute);

  if (
    relativeResolved === '..' ||
    relativeResolved.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativeResolved)
  ) {
    throw new Error(`Заборонено вихід за межі репозиторію: ${relative}`);
  }

  const base = path.basename(absolute).toLowerCase();

  if (/^\.env(\..+)?$/.test(base) && base !== '.env.example') {
    throw new Error(`Агенту заборонено працювати з секретами: ${relative}`);
  }

  return absolute;
}

function createFileOps(root: string): FileOps {
  const hidden = new Set(['node_modules', '.git', '.next']);

  return {
    async list(dir) {
      const entries = await readdir(resolveInside(root, dir), {
        withFileTypes: true,
      });

      return entries
        .filter((entry) => !hidden.has(entry.name))
        .map((entry) =>
          entry.isDirectory() ? `${entry.name}/` : entry.name,
        )
        .sort();
    },

    async read(filePath) {
      return readFile(resolveInside(root, filePath), 'utf8');
    },

    async write(filePath, content) {
      const absolute = resolveInside(root, filePath);

      await mkdir(path.dirname(absolute), {
        recursive: true,
      });

      await writeFile(absolute, content, 'utf8');
    },
  };
}

async function main(): Promise<void> {
  const prompt = process.argv.slice(2).join(' ').trim();

  if (!prompt) {
    console.error(
      'Вкажи завдання. Наприклад: Створи notes.txt з текстом hi',
    );
    process.exitCode = 1;
    return;
  }

  const root = process.cwd();
  const agent = createAgent(
    pickModel(),
    createFileOps(root),
  );

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const result = await runWithApproval(
      agent,
      prompt,
      async (toolName, input) => {
        const answer = await rl.question(
          `Дозволити ${toolName} з аргументами ${JSON.stringify(input)}? (y/n) `,
        );

        return answer.trim().toLowerCase() === 'y';
      },
    );

    console.log('\nРезультат агента:');
    console.log(result.final.output);

    console.log('\nКроків:', result.steps.length);
    console.log('Вхідні токени:', result.usage.inputTokens);
    console.log('Вихідні токени:', result.usage.outputTokens);
  } finally {
    rl.close();
  }
}

const currentFile = fileURLToPath(import.meta.url);
const executedFile = process.argv[1]
  ? path.resolve(process.argv[1])
  : '';

if (executedFile === currentFile) {
  main().catch((error: unknown) => {
    console.error(
      'Помилка агента:',
      error instanceof Error
        ? `${error.message}\n${JSON.stringify(error, Object.getOwnPropertyNames(error), 2)}`
        : String(error),
    );
    process.exitCode = 1;
  });
}
