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