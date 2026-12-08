# Subagents — Lab 2

## 1. Explorer

### Завдання

Дослідити структуру репозиторію, визначити призначення проєкту, основні директорії, ключові модулі, команди перевірки та обмеження доступу. Не змінювати файли.

### Результат

Explorer дослідив репозиторій `agentic-course-lab2`.

Призначення проєкту — навчальний репозиторій лабораторних робіт з дисципліни «Агентна інженерія».

У межах Lab 2 реалізовано основу системи пошуку за документацією Python, підготовлено корпус документів, baseline та механізми оцінювання.

### Основні директорії

| Директорія | Призначення |
|---|---|
| `app/` | Next.js App Router, сторінки та API routes |
| `src/agent/` | Agent loop, адаптери та інструменти |
| `src/search/` | BM25, Reciprocal Rank Fusion та hybrid search |
| `src/verify/` | Схеми результатів перевірки |
| `src/otel/` | Інтеграція трасування |
| `scripts/` | Індексація, baseline, перевірки та допоміжні CLI-скрипти |
| `tests/` | Автоматизовані тести Vitest і Playwright |
| `docs/lab2/` | Специфікація, оцінювання, документація Lab 2 |
| `data/python-docs/` | Локальний корпус HTML-документів Python |
| `data/baseline/` | Результати baseline та пошуковий індекс |
| `.opencode/agents/` | Конфігурації субагентів |

### Ключові модулі

- `src/agent/agent-loop.ts` — власний цикл агента.
- `src/agent/agent-aisdk.ts` — інтеграція з AI SDK.
- `src/agent/tools.ts` — інструменти агента.
- `src/search/bm25.ts` — пошук BM25.
- `src/search/rrf.ts` — об'єднання результатів пошуку.
- `src/search/hybrid-search.ts` — гібридний пошук.
- `src/verify/schema.ts` — схема результатів перевірки.
- `scripts/index-docs.ts` — індексація документів.
- `scripts/baseline.ts` — запуск baseline-оцінювання.
- `scripts/verify.ts` — перевірка критеріїв.

### Команди перевірки

За інформацією з `package.json`:

```bash
npm test
npm run typecheck
npm run lint
npm run e2e
npm run verify
npm run build
```

### Що бачить / чого не бачить Explorer

- Бачить: формулювання задачі, власний системний промпт ролі (`.opencode/agents/explorer.md`) і репозиторій у режимі читання.
- Не бачить: за конфігурацією не отримує історію батьківської розмови; не редагує файли й не запускає команди (`edit: deny`, `bash: deny`, `task: deny`; `model: inherit`).
- Доказ ізоляції: `.agent-log/explorer-isolation.txt` містить запит «Який саме файл ми щойно обговорювали в попередній розмові?» і дослівну відповідь Explorer, що він не бачить цієї інформації й не має памʼяті між розмовами.

## 2. Spec Auditor

### Завдання

Звірити наданий diff із критеріями приймання в `docs/lab2/spec.md` перед злиттям змін і повернути для кожного критерію `pass`, `fail` або `unknown` із причиною та посиланням на файл. Файли не редагувати.

### Конфігурація

- Файл: `.opencode/agents/spec-auditor.md`; `mode: subagent`; `edit: deny`, `bash: deny`; окремого поля `model` у конфігурації немає.

### Що бачить

- `docs/lab2/spec.md` — обсяг, вимірювані цілі та критерії приймання AC-1…AC-7;
- наданий йому diff;
- формулювання задачі в запуску.

### Чого не бачить і не робить

- За конфігурацією не отримує історію батьківської розмови: його вхід — лише промпт ролі, задача, `spec.md` і diff.
- Не редагує файли й не запускає команди (`edit: deny`, `bash: deny`), тому не може сам виправити те, що аудитує.
- Якщо доказів у diff недостатньо, зобов'язаний повернути `unknown`, а не здогадуватися.

### Результат

Рядок на кожен критерій у форматі `номер | pass/fail/unknown | причина з посиланням на файл`, наприкінці — перелік критеріїв зі статусами `fail` та `unknown`.

### Фактичні запуски

Історичні CLI-запуски 2026-12-07 (метадані сесій OpenCode: `explorer` о 14:48:23Z, `spec-auditor` о 14:49:50Z, а також додаткові сесії auditor о 14:53:38Z і 14:55:33Z) дали файли `.agent-log/explorer-report.txt`, `.agent-log/explorer-isolation.txt`, `.agent-log/spec-auditor-report.txt` і `.agent-log/spec-auditor-verdict.txt` (останні два збережено у UTF-16 із пошкодженим кодуванням тексту; статуси критеріїв у них читабельні).

Новий запуск на поточному diff виконано командою `opencode run --agent spec-auditor` (сесія `ses_dacbdc652ffeGbA5ZEqsoqLRHH`, створена 2026-12-08T01:26:18Z; у CLI-виводі модель — `tinsel-alpha-free`, у полі `model` сховища сесій значення null). Перевірений diff: [`docs/lab2/auditor-diff.patch`](./auditor-diff.patch) — `git diff HEAD` за файлами `docs/lab2/spec.md`, `docs/lab2/baseline.md`, `docs/lab2/baseline-evaluation.md`, `docs/lab2/eval-report.md`, `docs/lab2/subagents.md`, `docs/lab2/autonomy-log.md`, `src/rag/embed.ts` (41389 байт, SHA-256 `27A2835B8CF43E377B7B3D9E377761E961F8B016D2D1C87F5C8F62731271168A`, згенеровано безпосередньо перед запуском; подальші правки цього файлу у знімок не входять).

Дослівний звіт запуску:

| Критерій | Статус | Доказ із посиланням на файл |
|---|---|---|
| AC-1 | unknown | У `docs/lab2/spec.md:105` потрібні `data/index.json`, тест `loadIndex` у `tests/index.test.ts` і реєстр у `provenance.md`; у diff є лише посилання на `provenance.md` (`auditor-diff.patch:264`) та згадки читання індексу й модулів індексації (`auditor-diff.patch:355`, `auditor-diff.patch:359`). Немає доказу кількості документів ≥10 ані успішного завантаження індексу саме в цьому diff. |
| AC-2 | unknown | Поріг Precision@5 ≥0.80 задано в `docs/lab2/spec.md:106`. У hunk `docs/lab2/eval-report.md` у diff указано Recall@5 = 0.45 і MRR@5 = 0.29 (`auditor-diff.patch:247`), але немає числового значення Precision@5, тому поріг за diff підтвердити або спростувати не можна. |
| AC-3 | pass | У `docs/lab2/eval-report.md` (context у diff) зафіксовано **70% (14 correct із 20)** і розподіл 14 correct, 2 partial, 4 wrong (`auditor-diff.patch:225-226`); там само підсумовано «14 із 20» правильних та повних (`auditor-diff.patch:245`). Це відповідає порогу ≥70% із `docs/lab2/spec.md:107`. |
| AC-4 | fail | Поріг — 100% відповідей із джерелами мають ≥1 коректне цитування (`docs/lab2/spec.md:108`). У `docs/lab2/eval-report.md` у diff указано частку відповідей із цитатою **0% (0 із 20)** і частку з правильною цитатою **0%** (`auditor-diff.patch:231-232`), що нижче порогу. |
| AC-5 | pass | Поріг для трьох `unanswerable` operationalized як 3 із 3 (`docs/lab2/spec.md:109`). У `docs/lab2/eval-report.md` у diff указано **3/3** правильних відмов (`auditor-diff.patch:229`) і «усі три запити поза корпусом відхилено» (`auditor-diff.patch:245`). Там же є застереження, що результат не є незалежним виміром через калібрування порогу на тих самих трьох запитах (`auditor-diff.patch:250`), але числова умова AC-5 у специфікації виконана. |
| AC-6 | unknown | Diff показує 23 запити (`auditor-diff.patch:215`) і твердження про пройдені `typecheck`, `lint`, `npm test` (`auditor-diff.patch:80-82`), проте не показує результату валідатора з `docs/lab2/spec.md:110` і не підтверджує виконання саме офлайн; conjunctive-критерій повністю за diff не підтверджений. |
| AC-7 | unknown | Поріг — медіана затримки пошуку ≤2 с (`docs/lab2/spec.md:111`). У hunk `docs/lab2/eval-report.md` у diff немає такого числового виміру; `EMBED_TIMEOUT_MS = 60_000` у `src/rag/embed.ts` (`auditor-diff.patch:369-370`) є стелею очікування embed-запиту, а не медіаною часу пошуку. |

Критерії зі статусом fail: AC-4.

Критерії зі статусом unknown: AC-1, AC-2, AC-6, AC-7.

## 3. Граф залежностей субагентів (крок 07)

Граф і бюджет живуть у [`budget.md`](./budget.md); тут — лише залежності кожного субагента.

| Субагент | Від чого залежить | Результат на вході | Що створює | З ким може виконуватися паралельно |
|---|---|---|---|---|
| `explorer` | ні від чого (read-only) | структура репозиторію, `AGENTS.md`, списки файлів | звіт у чат; файлів не пише | із `spec-auditor`, поки вистачає моделі |
| `spec-auditor` | `docs/lab2/spec.md`, наданий diff | diff, критерії приймання | звіт у чат; файлів не пише | із `explorer`, поки вистачає моделі |

Обидва агенти read-only, тому їхнє паралельне виконання безпечне щодо файлів. Спільний ресурс у них — локальна Ollama: якщо вона обслуговує запити по черзі, паралельність не дасть прискорення. Це саме той випадок, який перевіряється лічильниками в `budget.md`.

Гілки пулу `parallel-eval` не є субагентами: це незалежні обробки запитів, які читають індекс і повертають результат у пам'ять. Їхній граф і бюджет описано в [`budget.md`](./budget.md).

## 4. Уточнення до карти Explorer

`src/search/hybrid-search.ts` лишається legacy-реалізацією baseline-індексу. Актуальні модулі кроку 05 розташовані в `src/rag/`: `bm25.ts`, `rrf.ts`, `search.ts`, `cite.ts`, `answer.ts`; індексація кроку 04 — `src/rag/chunk.ts`, `embed.ts`, `store.ts`, `indexer.ts`.