/**
 * Генерація відповіді за знайденими фрагментами (крок 05).
 * Системна інструкція, модель і ліміт ті самі, що в baseline:
 * відрізняється лише користувацький текст із доданим контекстом.
 */

import { messagesModel } from '../agent/adapters';
import { MODELS } from '../models';
import {
  extractCitationIds,
  formatCitation,
  validateAnswer,
  type CitableChunk,
} from './cite';
import type { SearchHit } from './search';

const MODEL = 'qwen3:4b-instruct-2507-q4_K_M';
const BASE_URL = MODELS.local.baseUrl ?? 'http://localhost:11434';
const MAX_TOKENS = 120;
const TIMEOUT_MS = 180_000;

export const SYSTEM_PROMPT = `/no_think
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

export interface AnswerResult {
  readonly text: string;
  readonly citedDocs: string[];
  readonly citationIds: string[];
  readonly problems: string[];
  readonly usage: {
    readonly inputTokens?: number;
    readonly outputTokens?: number;
  };
}

function toCitable(hit: SearchHit): CitableChunk {
  return {
    id: hit.chunkId,
    docId: hit.docId,
    heading: hit.heading,
    start: hit.start,
    end: hit.end,
    text: hit.text,
  };
}

export function formatContext(hits: readonly SearchHit[]): string {
  return hits
    .map(
      (hit, index) =>
        `${index + 1}. ${formatCitation(toCitable(hit))}\n${hit.text}`,
    )
    .join('\n\n');
}

export function buildUserPrompt(
  query: string,
  hits: readonly SearchHit[],
): string {
  return `Фрагменти документації:\n\n${formatContext(hits)}\n\nПитання: ${query}`;
}

export async function answerWithContext(
  query: string,
  hits: readonly SearchHit[],
): Promise<AnswerResult> {
  if (hits.length === 0) {
    return {
      text: 'У наданих документах немає інформації для відповіді.',
      citedDocs: [],
      citationIds: [],
      problems: ['Пошук не повернув жодного фрагмента.'],
      usage: {},
    };
  }

  const turn = await model(
    SYSTEM_PROMPT,
    [
      {
        role: 'user',
        text: buildUserPrompt(query, hits),
      },
    ],
    [],
  );

  const served = hits.map((hit) => ({ id: hit.chunkId }));
  const citationIds = extractCitationIds(turn.text);
  const citedDocs = [
    ...new Set(citationIds.map((id) => id.split('#')[0]!)),
  ];

  return {
    text: turn.text,
    citedDocs,
    citationIds,
    problems: validateAnswer(turn.text, served),
    usage: turn.usage,
  };
}
