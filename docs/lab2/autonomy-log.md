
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
```

## 3. Калібрування верифікатора (крок 03)

- Виконано прогін `scripts/verify.ts` на 10 калібрувальних кейсах з `docs/lab2/calibration/cases/` моделлю `llama3.2:3b` через локальну Ollama.
- Для кожного кейса запускався лише цільовий критерій: додано аргумент `--criterion`; типова поведінка `npm run verify` без нього не змінилася.
- Збігів із ручними оцінками: **4 з 10 (40.0%)**; розбіжностей: **6**.
- Напрями розбіжностей: `pass → unknown` (2), `fail → unknown` (1), `unknown → pass` (2), `unknown → fail` (1).
- Фактичні результати: `docs/lab2/calibration/model-results.md`. Ручні оцінки після прогону не змінювалися.

### Контрольоване блокування

- У тимчасовому worktree видалено `data/python-docs/10-stdlib.html` і `data/python-docs/11-venv.html`.
- `scripts/verify.ts --criterion 1` повернув `fail`: «У локальному корпусі знайдено лише 9 HTML-документів замість необхідних 10.» та `EXIT=1`.
- Після відновлення файлів той самий diff дав `pass`: «У локальному корпусі знайдено 11 HTML-документів.» та `EXIT=0`.
- Докази: `docs/lab2/calibration/controlled/`.

### Тести верифікатора

- Чисті функції винесено в `src/verify/core.ts`.
- `tests/verify.test.ts` покриває `src/verify/schema.ts` і чисті функції верифікатора.
- Результат: **32 тести пройшли**.

## 4. Індексація корпусу (крок 04)

- Корпус: **11** UTF-8 `.md` файлів у `corpus/`, отримані з `data/python-docs/*.html` скриптом `scripts/prepare-corpus.ts`. ID: `doc-01`…`doc-11`.
- Правило фрагментації: максимум **1200**, мінімум **200** (ціль для склеювання), перекриття **120** символів; межі за заголовками, потім абзацами, реченнями, пробілом.
- Ембедер: `nomic-embed-text:latest` через локальну Ollama, **768** вимірів, префікси `search_document:` / `search_query:`.
- Індекс: `data/index.json` — **235** фрагментів, 11 документів, медіана **1000**, мін **137**, макс **1200** символів, **2.38 МБ**, побудова **182.8 с**.
- Команда: `npm run index` (`scripts/build-index.ts`).
- Тести: `tests/index.test.ts` (12 тестів) перевіряють відновлення кожного фрагмента за `start`/`end`, розмірність 768, `sha256` документів і детермінованість на `fakeEmbedder`.
- Документація: `docs/lab2/indexing.md`.
- Повторна побудова індексу дала ідентичний SHA-256 (`6244376BB5058FFD2E05D4416B0B43F3BE779A51C699EF154A61548397D08834`); час першого прогону 182.8 с, повторного — 345.3 с.

## 5. Фінальні перевірки

- `npm run typecheck` — пройшло.
- `npm run lint` — пройшло.
- `npm test` — 9 файлів, **136 тестів пройшли**.
- `npm run verify` на `docs/lab2/verify-input.diff` моделлю `llama3.2:3b` — **EXIT=0**: критерій 1 `pass`, критерії 2–7 `unknown`, жодного `fail`.