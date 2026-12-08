# Lab 2 — зміст пакета доказів

Цей файл — навігація лабораторною роботою 2 «Python Documentation Search Assistant»: кожен виконаний крок, його основні артефакти та де лежать числа. Кроки 08–09 (MCP-сервер та його підключення) у цьому пакеті **не виконано**: файлів `mcp-spec.md` і `mcp-integration.md` немає, і вони тут не видаються за виконані.

## Навігація за кроками

| Крок | Артефакти |
|---|---|
| 00 — Специфікація | [`spec.md`](./spec.md) (обсяг, вимірювані цілі, критерії AC-1…AC-7), [`provenance.md`](./provenance.md) (походження та ліцензії 11 документів корпусу) |
| 01 — Еталонний набір і базова лінія | [`eval-set.md`](./eval-set.md), [`baseline.md`](./baseline.md), [`baseline-evaluation.md`](./baseline-evaluation.md), набір [`golden/queries.jsonl`](./golden/queries.jsonl), сирі результати `data/baseline/results.jsonl` та метадані `data/baseline/metadata.json` |
| 02 — Субагенти | [`subagents.md`](./subagents.md) (Explorer і Spec Auditor, межі контексту, залежності), конфігурації [`.opencode/agents/explorer.md`](../../.opencode/agents/explorer.md) і [`.opencode/agents/spec-auditor.md`](../../.opencode/agents/spec-auditor.md) |
| 03 — Верифікатор | [`verifier.md`](./verifier.md), [`verify-input.diff`](./verify-input.diff), калібрування в [`calibration/`](./calibration/) |
| 04 — Індексація | [`indexing.md`](./indexing.md), індекс `data/index.json`, команда `npm run index` |
| 05 — Гібридний пошук | [`retrieval.md`](./retrieval.md), реалізація в `src/rag/` |
| 06 — Оцінювання | [`eval-report.md`](./eval-report.md), результати прогону [`eval-run.json`](./eval-run.json), ручна перевірка [`eval-manual-review.md`](./eval-manual-review.md), траса [`traces/eval-run.png`](./traces/eval-run.png) |
| 07 — Паралельність: граф, бюджет, маршрутизація | [`budget.md`](./budget.md) (граф залежностей, бюджет до запуску, маршрутизація, фактичні результати ширин 1/2/4/8, лічильники Ollama), [`parallel-run.json`](./parallel-run.json), [`parallel-runs/`](./parallel-runs/), текстові експорти трас у [`traces/`](./traces/) |
| 10 — Пакет доказів | цей файл; підсумкові числа «до і після» — у [`eval-report.md`](./eval-report.md) |

Журнал автономності: [`autonomy-log.md`](./autonomy-log.md). У ньому є окремий аудит-розділ про відповідність вимозі «щонайменше чотири сесії»: повноцінних сесійних записів із датами, моделями агентів, режимами дозволів і втручаннями користувача наразі немає, і ці поля не вигадано — їх потрібно підтвердити за журналами сесій.

## Невиконана вимога кроку 07 (скриншоти трас)

Файли `docs/lab2/traces/parallel-before.png` і `docs/lab2/traces/parallel-after.png` існують, але мають **0 байтів** — це не траси, а порожні заглушки, і вони не зараховуються як виконана вимога офіційного кроку 07. Натомість у `traces/` лежать текстові експорти реальних прогонів (`parallel-before.txt`, `parallel-after.txt`, `parallel-width-4.txt`, `parallel-width-8.txt`) із тими самими числами; вони не є скриншотами. Щоб закрити вимогу, потрібно вручну зняти скриншоти трас послідовного (ширина 1) і паралельного прогонів із видимими часом і токенами в інструменті трасування (напр., Langfuse з налаштованими ключами) та перезаписати ці два файли. Існуючий `traces/eval-run.png` при цьому зберігається як є.

## Підсумкові числа «до і після»

Зведено в одному місці у [`eval-report.md`](./eval-report.md): розділ «Два числа поруч» — baseline проти пошукового прогону кроку 06, і розділ «Підсумок» — перевірюваний висновок із числами. Для паралельності кроку 07 числа «до і після» (ширини 1, 2, 4, 8) зібрано в [`budget.md`](./budget.md), розділ «Результати».

## Інструменти та версії (підтверджено в репозиторії)

| Інструмент / модель | Версія чи значення | Де підтверджено |
|---|---|---|
| OpenCode на Windows | `v2.4.4` | `opencode --version` |
| Node.js | `v26.14.0` | `node -v`, `docs/lab2/budget.md` |
| tsx | `4.23.13` | `npx tsx --version`, `docs/lab2/budget.md` |
| AI SDK (`ai`) | `7.1.1` | `npm ls ai`, `docs/lab2/budget.md` |
| Генерація відповідей (baseline, крок 06, крок 07) | `qwen3:4b-instruct-2507-q4_K_M`, Ollama локально | `data/baseline/metadata.json`, `scripts/parallel-eval.ts` |
| Ембединг | `nomic-embed-text:latest` (768 вимірів), Ollama локально | `src/rag/embed.ts`, `docs/lab2/indexing.md` |
| Верифікатор (крок 03) | `llama3.2:3b`, Ollama локально | `docs/lab2/verifier.md`, `docs/lab2/calibration/README.md` |

## CI

Зелений прогін CI для лабораторної гілки: [CI run 47773809252](https://github.com/mariacicerska/agentic-course/actions/runs/47773809252) — workflow `CI`, гілка `lab2/spec-search-mcp`, коміт `364d6c4` («Complete Lab 2 step 06 evaluation»), статус `completed`, висновок `success`. Це прогін саме цієї гілки, а не `main`.

Брама «зелений CI на `main`» станом на зараз **не виконана**: `main` не містив цих змін, а прогін вище зроблено на лабораторній гілці. `npm run verify` у CI також не входить до workflow — це документована локальна вимога, а не автоматична CI-брама.

## Як відтворити основні запуски

Потрібна локально запущена Ollama з моделями вище; секрети для цих запусків не потрібні (локальні виклики, $0).

```bash
npm install

# Індексація корпусу (крок 04)
npm run index

# Валідація еталонного набору (крок 01)
npx tsx scripts/validate-golden.ts docs/lab2/golden/queries.jsonl

# Базова лінія без пошуку (крок 01; 23 запити до локальної моделі)
npx tsx scripts/baseline.ts

# Пошук за запитом (крок 05)
npx tsx scripts/search.ts "Що таке f-рядки?"

# Верифікатор (крок 03)
npm run verify

# Перевірки якості
npm run typecheck
npm run lint
npm test
```

MCP-сервер (кроки 08–09) не реалізовано, тому команди його запуску тут немає.
