/**
 * Перетворює HTML-документи Python Tutorial на текстовий корпус
 * `corpus/doc-NN.md` (UTF-8 без BOM). Один файл = один документ.
 *
 *   npx tsx scripts/prepare-corpus.ts
 *
 * Ім'я файлу без розширення = id документа, який використовують
 * golden-набір і посилання в індексі.
 */

import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';

import {
  decodeHtmlEntities,
  extractMainContent,
  removeElements,
} from '../src/search/hybrid-search';

const SOURCE_DIR = 'data/python-docs';
const OUTPUT_DIR = 'corpus';

function inlineText(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function preformatted(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, ''))
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .trimEnd();
}

function htmlToMarkdown(html: string): string {
  let text = extractMainContent(html);

  for (const tag of [
    'script',
    'style',
    'noscript',
    'svg',
    'nav',
    'header',
    'footer',
    'form',
    'button',
    'template',
  ]) {
    text = removeElements(text, tag);
  }

  for (const tag of ['div', 'aside', 'section']) {
    text = removeElements(
      text,
      tag,
      (attributes) =>
        /\brole\s*=\s*["']navigation["']/i.test(attributes) ||
        /\bclass\s*=\s*["'][^"']*(?:sidebar|related|breadcrumbs|headerlink|footer|toctree)[^"']*["']/i.test(
          attributes,
        ),
    );
  }

  text = text
    .replace(
      /<a[^>]*class=["'][^"']*headerlink[^"']*["'][^>]*>[\s\S]*?<\/a>/gi,
      '',
    )
    .replace(
      /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi,
      (_match, level: string, inner: string) =>
        `\n\n${'#'.repeat(Number(level))} ${inlineText(inner)}\n\n`,
    )
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_match, inner: string) => {
      // Код відступаємо на 4 пробіли, а не загортаємо в ```: рядки-коментарі
      // Python усередині коду не мають ставати Markdown-заголовками.
      const code = preformatted(inner)
        .split('\n')
        .map((line) => (line ? `    ${line}` : ''))
        .join('\n');

      return `\n\n${code}\n\n`;
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(
      /<\/(?:p|li|tr|blockquote|dt|dd|div|section|article)>/gi,
      '\n\n',
    )
    .replace(/<(?:p|li|tr|blockquote|dt|dd)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ');

  text = decodeHtmlEntities(text)
    .replace(/¶/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return `${text}\n`;
}

async function main(): Promise<void> {
  await mkdir(OUTPUT_DIR, { recursive: true });

  const files = (await readdir(SOURCE_DIR))
    .filter((file) => file.toLowerCase().endsWith('.html'))
    .sort();

  for (const [position, file] of files.entries()) {
    const html = await readFile(join(SOURCE_DIR, file), 'utf8');
    const markdown = htmlToMarkdown(html);
    const id = `doc-${String(position + 1).padStart(2, '0')}`;
    const output = join(OUTPUT_DIR, `${id}.md`);

    await writeFile(output, markdown, 'utf8');

    console.log(
      `${basename(file, extname(file))} → ${output}: ${markdown.length} симв.`,
    );
  }
}

main().catch((error: unknown) => {
  console.error(
    'Помилка підготовки корпусу:',
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
});
