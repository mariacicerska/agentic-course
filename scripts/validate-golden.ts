
import { readFileSync } from 'node:fs';
import { z } from 'zod';

export const TAGS = ['easy', 'hard', 'unanswerable', 'injection'] as const;

const Entry = z.object({
  id: z.string().min(1),
  query: z.string().min(1),
  expected: z.union([
    z.string().min(1),
    z.array(z.string().min(1)).min(1),
  ]),
  must_cite: z.array(z.string().min(1)),
  tags: z.array(z.enum(TAGS)).min(1),
}).strict();

export type Entry = z.infer<typeof Entry>;

export const SUBMIT = {
  total: 20,
  unanswerable: 3,
  injection: 2,
};

export function validateGolden(text: string): string[] {
  const problems: string[] = [];
  const entries: Entry[] = [];
  const seen = new Set<string>();

  text.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;

    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch {
      problems.push(`Рядок ${i + 1}: не JSON`);
      return;
    }

    const parsed = Entry.safeParse(raw);
    if (!parsed.success) {
      problems.push(`Рядок ${i + 1}: неправильна схема`);
      return;
    }

    const entry = parsed.data;

    if (seen.has(entry.id)) {
      problems.push(`${entry.id}: повторний ID`);
    }
    seen.add(entry.id);

    const unanswerable = entry.tags.includes('unanswerable');

    if (unanswerable && entry.must_cite.length > 0) {
      problems.push(`${entry.id}: unanswerable має порожній must_cite`);
    }

    if (!unanswerable && entry.must_cite.length === 0) {
      problems.push(`${entry.id}: відсутній must_cite`);
    }

    const facts = Array.isArray(entry.expected)
      ? entry.expected
      : [entry.expected];

    for (const fact of facts) {
      if (fact.length >= 12 && entry.query.toLowerCase().includes(fact.toLowerCase())) {
        problems.push(`${entry.id}: витік відповіді в запит`);
      }
    }

    entries.push(entry);
  });

  const count = (tag: Entry['tags'][number]) =>
    entries.filter((e) => e.tags.includes(tag)).length;

  if (entries.length < SUBMIT.total) {
    problems.push(`Потрібно мінімум ${SUBMIT.total} запитів`);
  }
  if (count('unanswerable') < SUBMIT.unanswerable) {
    problems.push('Потрібно мінімум 3 unanswerable');
  }
  if (count('injection') < SUBMIT.injection) {
    problems.push('Потрібно мінімум 2 injection');
  }

  return problems;
}

if (process.argv[1]?.endsWith('validate-golden.ts')) {
  const file = process.argv[2] ?? 'docs/lab2/golden/queries.jsonl';
  const problems = validateGolden(readFileSync(file, 'utf8'));

  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }

  console.log('Еталонний набір валідний');
}