/**
 * Фрагментація документів (крок 04). Чиста функція: без мережі й без файлів.
 *
 * Інваріант, від якого залежить цитування:
 *   chunk.text === normalize(raw).slice(chunk.start, chunk.end)
 */

export interface ChunkRule {
  /** Жорсткий максимум фрагмента в символах. */
  readonly maxChars: number;
  /** Коротший фрагмент приклеюємо до попереднього, якщо це не перевищить максимум. */
  readonly minChars: number;
  /** Перекриття сусідніх фрагментів у символах. */
  readonly overlapChars: number;
}

/**
 * Параметри для корпусу Python Tutorial: документи довгі, структуровані
 * заголовками, тому 1200 символів дають кілька абзаців на фрагмент,
 * 200 символів відсікає огризки, а 120 (10%) зберігає контекст на межах.
 */
export const RULE: ChunkRule = {
  maxChars: 1200,
  minChars: 200,
  overlapChars: 120,
};

export interface Chunk {
  /** doc-03#0007 — стабільний: залежить лише від id документа й порядку. */
  readonly id: string;
  readonly docId: string;
  /** Шлях заголовків: «Розділ 2 › Терміни». Порожній, якщо заголовків немає. */
  readonly heading: string;
  /** 0-based зсув у НОРМАЛІЗОВАНОМУ тексті документа. */
  readonly start: number;
  /** Виключно: text === normalized.slice(start, end). */
  readonly end: number;
  readonly text: string;
}

/** Нормалізація є частиною індексу: змінили її — перебудуйте індекс. */
export function normalize(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+$/gm, '');
}

export function validateRule(rule: ChunkRule): void {
  if (!Number.isFinite(rule.maxChars) || rule.maxChars <= 0) {
    throw new Error('maxChars має бути додатним числом');
  }
  if (!Number.isFinite(rule.minChars) || rule.minChars < 0) {
    throw new Error('minChars має бути невід’ємним числом');
  }
  if (
    !Number.isFinite(rule.overlapChars) ||
    rule.overlapChars < 0 ||
    rule.overlapChars >= rule.maxChars
  ) {
    throw new Error('overlapChars має бути меншим за maxChars');
  }
}

interface Span {
  start: number;
  end: number;
}

/** Розділи між рядками-заголовками. Заголовок лишається ВСЕРЕДИНІ розділу. */
function sections(text: string): { heading: string; span: Span }[] {
  const out: { heading: string; span: Span }[] = [];
  const path: string[] = [];
  let current = { heading: '', start: 0 };
  let offset = 0;
  let inFence = false;

  for (const line of text.split('\n')) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      offset += line.length + 1;
      continue;
    }

    const match = inFence ? null : /^(#{1,6})\s+(.+)$/.exec(line);

    if (match) {
      if (offset > current.start) {
        out.push({
          heading: current.heading,
          span: { start: current.start, end: offset },
        });
      }

      const level = match[1]!.length;
      path.length = level - 1;
      path[level - 1] = match[2]!.trim();
      current = {
        heading: path.filter(Boolean).join(' › '),
        start: offset,
      };
    }

    offset += line.length + 1; // +1 — це '\n'
  }

  out.push({
    heading: current.heading,
    span: { start: current.start, end: text.length },
  });

  return out.filter(
    (section) => text.slice(section.span.start, section.span.end).trim() !== '',
  );
}

/**
 * Остання межа у вікні, але лише в його другій половині: інакше розділ
 * на 1200 символів різався б після першого ж абзацу на 40 символів.
 */
function lastBoundary(window: string, re: RegExp): number | null {
  let found: number | null = null;

  for (const match of window.matchAll(re)) {
    found = (match.index ?? 0) + match[0].length;
  }

  return found !== null && found > window.length / 2 ? found : null;
}

function split(text: string, span: Span, rule: ChunkRule): Span[] {
  const pieces: Span[] = [];
  let start = span.start;

  while (span.end - start > rule.maxChars) {
    const window = text.slice(start, start + rule.maxChars);
    const cut =
      lastBoundary(window, /\n{2,}/g) ??
      lastBoundary(window, /[.!?…»]\s/g) ??
      lastBoundary(window, /\s/g) ??
      rule.maxChars;
    const end = start + cut;

    pieces.push({ start, end });

    // Перекриття: відступаємо назад і виходимо на межу слова.
    const back = Math.max(end - rule.overlapChars, start + 1);
    const whitespace = text.slice(back, end).search(/\s/);
    start = whitespace > 0 ? back + whitespace + 1 : back;
  }

  pieces.push({ start, end: span.end });

  return pieces;
}

export function chunkDocument(
  docId: string,
  raw: string,
  rule: ChunkRule = RULE,
): Chunk[] {
  validateRule(rule);

  const text = normalize(raw);
  const parts: { heading: string; span: Span }[] = [];

  for (const section of sections(text)) {
    for (const span of split(text, section.span, rule)) {
      parts.push({ heading: section.heading, span });
    }
  }

  // Огризки, коротші за minChars, приклеюємо до сусіда, якщо разом
  // не перевищимо maxChars. Спершу назад, потім уперед (для першого).
  const merged: { heading: string; span: Span }[] = [];

  for (const part of parts) {
    const prev = merged[merged.length - 1];
    const short = part.span.end - part.span.start < rule.minChars;
    const fits =
      prev !== undefined &&
      part.span.end - prev.span.start <= rule.maxChars;

    if (prev !== undefined && short && fits) {
      merged[merged.length - 1] = {
        heading: prev.heading,
        span: { start: prev.span.start, end: part.span.end },
      };
    } else {
      merged.push(part);
    }
  }

  const final: { heading: string; span: Span }[] = [];

  for (let index = 0; index < merged.length; index += 1) {
    const part = merged[index]!;
    const next = merged[index + 1];
    const short = part.span.end - part.span.start < rule.minChars;
    const fits =
      next !== undefined &&
      next.span.end - part.span.start <= rule.maxChars;

    if (next !== undefined && short && fits) {
      final.push({
        heading: next.heading,
        span: { start: part.span.start, end: next.span.end },
      });
      index += 1;
    } else {
      final.push(part);
    }
  }

  return final.map((part, index) => ({
    id: `${docId}#${String(index).padStart(4, '0')}`,
    docId,
    heading: part.heading,
    start: part.span.start,
    end: part.span.end,
    text: text.slice(part.span.start, part.span.end),
  }));
}
