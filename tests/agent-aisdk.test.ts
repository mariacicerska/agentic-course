
import { describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModelV4GenerateResult } from '@ai-sdk/provider';

import {
  createAgent,
  runWithApproval,
  type FileOps,
} from '../src/agent/agent-aisdk';

const usage = {
  inputTokens: {
    total: 10,
    noCache: 10,
    cacheRead: 0,
    cacheWrite: 0,
  },
  outputTokens: {
    total: 5,
    text: 5,
    reasoning: 0,
  },
};

function toolCall(
  toolName: string,
  input: Record<string, unknown>,
  toolCallId = 'call-1',
): LanguageModelV4GenerateResult {
  return {
    content: [
      {
        type: 'tool-call',
        toolCallId,
        toolName,
        input: JSON.stringify(input),
      },
    ],
    finishReason: {
      unified: 'tool-calls',
      raw: 'tool-calls',
    },
    usage,
    warnings: [],
  };
}

function textResponse(): LanguageModelV4GenerateResult {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          summary: 'Готово',
          written: ['notes.txt'],
        }),
      },
    ],
    finishReason: {
      unified: 'stop',
      raw: 'stop',
    },
    usage,
    warnings: [],
  };
}

function createMockFs() {
  const fs: FileOps = {
    list: vi.fn(async () => ['README.md', 'src/']),
    read: vi.fn(async () => 'test content'),
    write: vi.fn(async () => {}),
  };

  return fs;
}

describe('AI SDK agent: approval', () => {
  it.each([
    { approved: false, writes: 0 },
    { approved: true, writes: 1 },
  ])(
    'виконує write_file лише після підтвердження: approved=$approved',
    async ({ approved, writes }) => {
      const fs = createMockFs();
      let callCount = 0;

      const model = new MockLanguageModelV4({
        doGenerate: async () => {
          callCount++;

          if (callCount === 1) {
            return toolCall('write_file', {
              path: 'notes.txt',
              content: 'hi',
            });
          }

          return textResponse();
        },
      });

      const agent = createAgent(model, fs);
      const ask = vi.fn(async () => approved);

      const result = await runWithApproval(
        agent,
        'Створи notes.txt з текстом hi',
        ask,
      );

      expect(ask).toHaveBeenCalledWith('write_file', {
        path: 'notes.txt',
        content: 'hi',
      });

      expect(fs.write).toHaveBeenCalledTimes(writes);

      if (approved) {
        expect(fs.write).toHaveBeenCalledWith(
          'notes.txt',
          'hi',
        );
      } else {
        expect(fs.write).not.toHaveBeenCalled();
      }

      expect(result.final.output).toEqual({
        summary: 'Готово',
        written: ['notes.txt'],
      });

      expect(result.steps.length).toBeGreaterThan(0);
      expect(result.usage.inputTokens).toBeGreaterThan(0);
      expect(result.usage.outputTokens).toBeGreaterThan(0);
    },
  );

  it('зупиняє цикл після maxSteps', async () => {
    const fs = createMockFs();
    let callCount = 0;

    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        callCount++;

        return toolCall(
          'list_files',
          { path: '.' },
          `list-${callCount}`,
        );
      },
    });

    const agent = createAgent(model, fs, 3);

    const result = await agent.generate({
      prompt: 'Покажи файли репозиторію',
    });

    expect(result.steps).toHaveLength(3);
    expect(model.doGenerateCalls).toHaveLength(3);
    expect(fs.list).toHaveBeenCalledTimes(3);

    expect(result.usage.inputTokens).toBeGreaterThan(0);
    expect(result.usage.outputTokens).toBeGreaterThan(0);

    expect(() => result.output).toThrow();
  });
});
