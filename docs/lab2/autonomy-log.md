
## 2. `docs/lab2/autonomy-log.md`

Повністю заміни вміст файлу:

```markdown
# Autonomy Log — Lab 2

## 1. Аналіз тестового покриття scripts/verify.ts

Під час аналізу тестового покриття встановлено, що жодна частина `scripts/verify.ts` не покрита автоматизованими тестами.

У репозиторії немає тесту, який імпортував би `scripts/verify.ts` або `src/verify/schema.ts`.

### Що містить tests/

| Файл | Що перевіряє |
|---|---|
| `tests/scripts.test.ts` | `scripts/doctor.ts`, `scripts/sync-skills.ts`, `scripts/transcript-to-jsonl.ts` |
| `tests/validate-golden.test.ts` | `scripts/validate-golden.ts` |
| `tests/agent-loop.test.ts` | `src/agent/agent-loop.ts`, `src/agent/adapters.ts`, `src/agent/tools.ts` |
| `tests/agent-aisdk.test.ts` | `src/agent/agent-aisdk.ts` |
| `tests/cost.test.ts` | `src/cost.ts`, `src/models.ts` |
| `tests/smoke.test.ts` | `app/layout.tsx`, `app/page.tsx` |
| `tests/home.spec.ts` | Playwright E2E |

`vitest.config.ts` включає `tests/**/*.test.ts` і `src/**/*.test.ts`. Наявні тести не перевіряють логіку `scripts/verify.ts`.

### Непокриті функції scripts/verify.ts

| Функція | Рядки | Покриття |
|---|---:|---|
| `loadChanges()` | 31–74 | Немає |
| `parseCriteria()` | 76–145 | Немає |
| `checkDiffForSecrets()` | 147–171 | Немає |
| `selectRelevantDiff()` | 173–228 | Немає |
| `extractJson()` | 230–248 | Немає |
| `checkOllama()` | 250–280 | Немає |
| `askModel()` | 282–424 | Немає |
| `main()` | 426–489 | Немає |
| `main().catch(...)` | 491–497 | Немає |

### Непокриті сценарії

- Парсинг критеріїв: табличний формат, нумерований список, фільтрація заголовків і роздільників, дедуплікація за ID.
- Перевірка секретів: виявлення `.env`, `.env.local` та секретів у diff.
- Вибір релевантного diff: розбиття на секції, оцінювання ключових слів та обрізання до `MAX_DIFF_CHARS`.
- Витяг JSON: обробка thinking-блоків, markdown-огорож і fallback.
- Перевірка Ollama: доступність сервера, HTTP-статус і наявність моделі.
- Запит до моделі: формування промпту, HTTP-запит, повторна спроба, валідація результатів і перевірка evidence.
- Оркестрація: читання специфікації, обробка порожнього diff, формування таблиці результатів та exit code.

### Спільна схема

`src/verify/schema.ts` експортує:

- `criterionVerdict`;
- `verifyReport`;
- `isBlocked`.

Єдиний споживач у репозиторії — `scripts/verify.ts`.

Цей модуль також не має окремих автоматизованих тестів.

### Причина

Допоміжні функції `scripts/verify.ts` оголошені локально та не експортуються. Для їх тестування потрібен окремий рефакторинг.

## 2. Виконання субагентів

### Explorer

Було запущено:

```powershell
opencode run --agent explorer "Побудуй карту репозиторію..."