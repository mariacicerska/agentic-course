Жодна частина scripts/verify.ts не покрита автоматизованими тестами. Це не прихована прогалина, а прямий факт: у репозиторії немає жодного тесту, який імпортував би scripts/verify.ts або src/verify/schema.ts, а сам verify.ts нічого не експортує.
Що містить tests/
Файл	Що перевіряє
tests/scripts.test.ts	Лише scripts/doctor.ts, scripts/sync-skills.ts, scripts/transcript-to-jsonl.ts — не verify.ts
tests/validate-golden.test.ts	scripts/validate-golden.ts
tests/agent-loop.test.ts	src/agent/agent-loop.ts, src/agent/adapters.ts, src/agent/tools.ts
tests/agent-aisdk.test.ts	src/agent/agent-aisdk.ts
tests/cost.test.ts	src/cost.ts, src/models.ts
tests/smoke.test.ts	app/layout.tsx, app/page.tsx
tests/home.spec.ts	Playwright E2E (виключений з Vitest)
vitest.config.ts включає tests/**/*.test.ts і src/**/*.test.ts; жоден із цих тестів не звертається до верифікатора.
Детальна карта scripts/verify.ts
Функція	Рядки	Покриття
loadChanges()	31–74	❌ немає
parseCriteria()	76–145	❌ немає
checkDiffForSecrets()	147–171	❌ немає
selectRelevantDiff()	173–228	❌ немає
extractJson()	230–248	❌ немає
checkOllama()	250–280	❌ немає
askModel()	282–424	❌ немає
main()	426–489	❌ немає
main().catch(...)	491–497	❌ немає
Конкретно без тестів залишаються:
- Парсинг критеріїв (parseCriteria, 76–145): табличний формат, нумерований список, фільтрація заголовків/роздільників, дедуплікація за ID.
- Перевірка на секрети (checkDiffForSecrets, 147–171): виявлення .env/.env.local у diff і регекс на API_KEY|SECRET|TOKEN|PASSWORD.
- Вибір релевантного diff (selectRelevantDiff, 173–228): розбиття на секції, оцінювання за ключовими словами, обрізання до MAX_DIFF_CHARS.
- Витяг JSON (extractJson, 230–248): прибирання  thinking-блоків і markdown-огорож, fallback на перший {…останній }.
- Перевірка Ollama (checkOllama, 250–280): доступність сервера, HTTP-статус, наявність моделі.
- Запит до моделі (askModel, 282–424): формування промпту й схеми, HTTP-запит, дві спроби, валідація через criterionVerdict, перевірка збігу ID, пониження pass/fail до unknown за недоказовим evidence.
- Оркестрація та вивід (main, 426–489): читання docs/lab2/spec.md, порожній diff, порожні критерії, таблиця результатів, exitCode = 1 при блокуванні.
Спільна схема
src/verify/schema.ts (23 рядки) експортує criterionVerdict, verifyReport і isBlocked, але теж не має тестів. Єдиний споживач у репозиторії — scripts/verify.ts (рядки 4–8, 377, 478).
Чому так
tests/scripts.test.ts задекларовано тестує «саме ЧИСТІ функції, а не CLI». Усі допоміжні функції verify.ts оголошені локально (function ...) і не експортуються, тож їх не можна імпортувати в тест без рефакторингу на кшталт export. Натомість doctor.ts, sync-skills.ts і transcript-to-jsonl.ts експортують свої чисті функції, тому й мають покриття.
Build · SubQ Savant 1.4 Free · 40.6s · 156.2 tok/s