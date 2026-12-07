# Індексація колекції

## 1. Колекція

- Документів: **11** (вимога: 10–40) · символів усього: **198 571** · мова: англійська (Python Tutorial).
- Де лежить: `corpus/` · як відтворюється: `npx tsx scripts/prepare-corpus.ts` з `data/python-docs/*.html`.
- Ім'я файлу = `id` документа: `corpus/doc-01.md` → `doc-01`.

`docs/lab2/spec.md` описує корпус як 11 документів Python Tutorial, але не містить поіменної таблиці `id`. Тому використано наскрізні `doc-01`…`doc-11` у порядку документів; саме ці `id` уже фігурують у `docs/lab2/golden/queries.jsonl` (поле `must_cite`) і в `docs/lab2/provenance.md`.

| id | Джерело | URL |
|---|---|---|
| doc-01 | `01-appetite.html` | https://docs.python.org/3/tutorial/appetite.html |
| doc-02 | `02-interpreter.html` | https://docs.python.org/3/tutorial/interpreter.html |
| doc-03 | `03-introduction.html` | https://docs.python.org/3/tutorial/introduction.html |
| doc-04 | `04-controlflow.html` | https://docs.python.org/3/tutorial/controlflow.html |
| doc-05 | `05-datastructures.html` | https://docs.python.org/3/tutorial/datastructures.html |
| doc-06 | `06-modules.html` | https://docs.python.org/3/tutorial/modules.html |
| doc-07 | `07-inputoutput.html` | https://docs.python.org/3/tutorial/inputoutput.html |
| doc-08 | `08-errors.html` | https://docs.python.org/3/tutorial/errors.html |
| doc-09 | `09-classes.html` | https://docs.python.org/3/tutorial/classes.html |
| doc-10 | `10-stdlib.html` | https://docs.python.org/3/tutorial/stdlib.html |
| doc-11 | `11-venv.html` | https://docs.python.org/3/tutorial/venv.html |

Ліцензія джерел — PSF License Version 2 (див. `docs/lab2/provenance.md`); корпус можна публікувати й індексувати.

## 2. Правило фрагментації і чому саме таке

- Межі: за заголовками Markdown. Довгий розділ добиваємо за порожнім рядком (абзац), потім за кінцем речення, потім за пробілом. Код у корпусі відступлений на 4 пробіли, тому рядки-коментарі Python не вважаються заголовками.
- Числа: максимум **1200** симв., мінімум **200** симв., перекриття **120** симв.
- Чому: документи Python Tutorial структуровані заголовками й абзацами; 1200 символів — це приблизно 2–4 абзаци, достатньо для повного пояснення, але не ціла сторінка. Перекриття 120 (10%) зберігає контекст на межах. Мінімум 200 — ціль для склеювання огризків: коротший фрагмент приклеюється до сусіда, якщо разом не перевищить максимум. Орієнтири вендорів (OpenAI 800/400 токенів, приклад Google 200/20, Anthropic «кілька сотень токенів») враховано як діапазон, але підставою є структура саме цих документів.
- Що вийшло: фрагментів **235**, довжина — медіана **1000**, мін **137**, макс **1200** симв. Один фрагмент коротший за 200 символів (перший фрагмент `doc-05`), бо він не має попереднього сусіда, а приклеїти його до наступного означало б перевищити максимум.

## 3. Ембедер

- `ollama:nomic-embed-text:latest`, **768** вимірів, локальна Ollama (`http://127.0.0.1:11434`), безкоштовно, без ключів.
- Це доступна в середовищі модель із розмірністю 768. Методичка як приклад локального шляху наводить `embeddinggemma-2:270m`; її в середовищі немає, тому взято `nomic-embed-text`.
- `nomic-embed-text` асиметричний: документи подаються з префіксом `search_document: `, запити — з `search_query: `. Префікси застосовуються в `src/rag/embed.ts`.
- Ембединг документів іде пакетами по 16: один великий пакет на 235 фрагментів перевантажував локальний runner Ollama.

## 4. Формат індексу

`data/index.json` (JSON, UTF-8):

- заголовок: `version`, `embedder`, `dimensions`, `rule`, `normalization`;
- `documents`: `id`, `path`, `sha256` нормалізованого тексту, `chars`;
- `chunks`: `id` (`doc-04#0012`), `docId`, `heading`, `start`, `end`, `text`, `vector`.

Інваріант: `chunk.text === normalize(rawDocument).slice(chunk.start, chunk.end)`.

`loadIndex()` у `src/rag/store.ts` перевіряє заголовок і падає з читабельною помилкою, якщо індекс зібрано іншим ембедером або іншої розмірності.

## 5. Команда перебудови

```bash
npm run index
```

Скрипт: `scripts/build-index.ts`. Він читає `corpus/*.md`, будує індекс і перезаписує `data/index.json` одним файлом у кінці.

Побудова: **235 фрагментів**, `data/index.json` — **2.38 МБ** на локальній Ollama (`nomic-embed-text`, 768 вимірів, пакетами по 16 текстів). Два послідовні прогони дали ідентичний SHA-256 (`6244376BB5058FFD2E05D4416B0B43F3BE779A51C699EF154A61548397D08834`); час залежить від навантаження Ollama (182.8 с і 345.3 с).

## 6. Тести

```bash
npm test
```

`tests/index.test.ts` перевіряє без мережі:

- інваріант `start`/`end` для кожного фрагмента;
- що кожен фрагмент `data/index.json` розв'язується назад у файл `corpus/`;
- що розмірність усіх векторів дорівнює 768;
- що `sha256` документів не змінився після побудови індексу;
- фрагментацію, `fakeEmbedder` і `createIndex` на підробленому ембедері.

## 7. Обмеження

- `data/baseline/search-index.json` — окремий legacy-індекс, зібраний `src/search/hybrid-search.ts` без префіксів `nomic`. Він не використовується кроком 04 і не перезаписується.
- Корпус англомовний; правило фрагментації в символах, тому для українських документів його треба було б переглянути.
