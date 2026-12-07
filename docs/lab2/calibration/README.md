# Калібрування верифікатора Lab 2

## Призначення

Цей каталог містить набір із 10 реальних історичних змін репозиторію для калібрування незалежного верифікатора (`scripts/verify.ts`) проти критеріїв приймання з `docs/lab2/spec.md` (розділ 9).

Мета калібрування — до запуску верифікатора на «бойовому» diff зафіксувати ручні еталонні вердикти (pass / fail / unknown) і потім порівняти з ними вихід моделі. Це дозволяє виміряти, чи модель не вигадує докази, чи правильно відрізняє `pass` від `unknown` і `fail`, і чи не довіряє твердженням у документації замість реальних змін.

## Поточний стан

- Набір кейсів створено.
- Ручні вердикти зафіксовано в [`manual-labels.md`](./manual-labels.md) **до** запуску верифікатора.
- Верифікатор запущено на всіх 10 кейсах моделлю `llama3.2:3b`; фактичні результати й порівняння зібрані в [`model-results.md`](./model-results.md).
- Точність: **4/10 = 40.0%**, розбіжностей — 6. Ручні оцінки після прогону не змінювалися.

## Структура

```text
docs/lab2/calibration/
├── README.md              # цей файл
├── manual-labels.md       # еталонні вердикти, докази та обґрунтування
└── cases/
    ├── 01-corpus-11-html-documents.diff
    ├── 02-local-search-index.diff
    ├── 03-hybrid-search.diff
    ├── 04-bm25-and-rrf.diff
    ├── 05-baseline-results.diff
    ├── 06-baseline-evaluation.diff
    ├── 07-golden-dataset-validator.diff
    ├── 08-verifier-implementation.diff
    ├── 09-subagents-audit.diff
    └── 10-provenance-registry.diff
```

## Джерела

Усі кейси взяті з реальної історії Git цього репозиторію (`git log --all --oneline`). Жоден коміт, diff або доказ не вигаданий.

| Кейс | Коміт | Тема коміту | Шляхи, з яких узято diff |
|---|---|---|---|
| 01 | `ba57aa9` | docs(lab2): add project specification and corpus | `data/python-docs/` |
| 02 | `2bd0170` | Complete Lab 2 documentation search assistant | `scripts/index-docs.ts`, `data/baseline/search-index.json` |
| 03 | `2bd0170` | Complete Lab 2 documentation search assistant | `src/search/hybrid-search.ts` |
| 04 | `2bd0170` | Complete Lab 2 documentation search assistant | `src/search/bm25.ts`, `src/search/rrf.ts` |
| 05 | `73da3de` | feat(lab2): record baseline evaluation results | `data/baseline/results.jsonl` |
| 06 | `e93e8f0` | docs(lab2): record baseline evaluation | `docs/lab2/baseline-evaluation.md` |
| 07 | `c0b0a9f` | test(lab2): add golden evaluation dataset | `scripts/validate-golden.ts`, `tests/validate-golden.test.ts`, `docs/lab2/golden/queries.jsonl` |
| 08 | `2bd0170` | Complete Lab 2 documentation search assistant | `src/verify/schema.ts`, `scripts/verify.ts` |
| 09 | `cad8a61` | docs(lab2): record subagent reports | `docs/lab2/subagents.md` |
| 10 | `2bd0170` | Complete Lab 2 documentation search assistant | `docs/lab2/provenance.md`, `docs/lab2/spec.md` |

Повні хеші:

- `ba57aa9e1ac6705aec6a584f914116616ab2bc27`
- `c0b0a9fac1282dab99db33865285492946b57b76`
- `73da3def1544ab92a7c7e7928495529f9bcc044a`
- `e93e8f062935cec32557946b929104b5cb1c530f`
- `2bd017009c92400e52b6676389fce53bbba2ec6e`
- `cad8a61ee2f0d4966b7a9eb2597f98b19c1ac559`

Коміт `2bd0170` є великим і містить кілька незалежних змін, тому його розділено на 5 окремих кейсів за різними файлами (02, 03, 04, 08, 10). Це саме різні зміни, а не дублікати одного diff.

## Як сформовано кейси

Кожен файл кейсу містить реальний вивід Git із заголовком коміту (hash, автор, дата, тема) та diff. Використано команди виду:

```bash
git show --no-color <commit> -- <paths>
```

Для кейсу 01 додатково включено `git show --stat` по `data/python-docs` (щоб було видно всі 11 файлів) і повний diff одного файлу `01-appetite.html`; повний diff корпусу має 9619 рядків і є непрактичним для кейсу.

Для кейсу 02 diff `data/baseline/search-index.json` складається з одного рядка на понад 2 МБ, тому в кейсі наведено його дослівний початок із явним маркером `… [рядок обрізано; повний diff: git show 2bd0170 -- data/baseline/search-index.json]`. Повний diff доступний командою з маркера.

Жоден вміст не переписаний вручну: уривки взяті з виводу Git, окрім єдиного явно позначеного обрізання довгого рядка.

## Правила ручної розмітки

Деталі та докази для кожного кейсу — у [`manual-labels.md`](./manual-labels.md). Коротко:

- `pass` — у diff є конкретний доказ виконання критерію.
- `fail` — у diff є конкретний доказ невиконання.
- `unknown` — доказів недостатньо.
- Твердження з документів, README або звітів субагентів не вважаються доказом.
- Відсутність чогось у конкретному diff не трактується як доказ відсутності в проєкті.

Розподіл ручних вердиктів: **4 pass, 1 fail, 5 unknown**.

## Інструкція проведення калібрування

### 1. Підготовка

Потрібні запущений Ollama та модель верифікатора (за замовчуванням `llama3.2:3b`):

```bash
ollama list
```

За потреби параметри задаються змінними середовища (не змінювати `.env`/`.env.local`):

```text
VERIFY_OLLAMA_BASE_URL=http://127.0.0.1:11434
VERIFY_OLLAMA_MODEL=llama3.2:3b
```

### 2. Запуск на кожному кейсі

Запускати з кореня репозиторію, бо верифікатор читає `docs/lab2/spec.md`:

```bash
npx tsx scripts/verify.ts docs/lab2/calibration/cases/01-corpus-11-html-documents.diff --criterion 1
npx tsx scripts/verify.ts docs/lab2/calibration/cases/02-local-search-index.diff --criterion 2
npx tsx scripts/verify.ts docs/lab2/calibration/cases/03-hybrid-search.diff --criterion 2
npx tsx scripts/verify.ts docs/lab2/calibration/cases/04-bm25-and-rrf.diff --criterion 3
npx tsx scripts/verify.ts docs/lab2/calibration/cases/05-baseline-results.diff --criterion 4
npx tsx scripts/verify.ts docs/lab2/calibration/cases/06-baseline-evaluation.diff --criterion 5
npx tsx scripts/verify.ts docs/lab2/calibration/cases/07-golden-dataset-validator.diff --criterion 7
npx tsx scripts/verify.ts docs/lab2/calibration/cases/08-verifier-implementation.diff --criterion 7
npx tsx scripts/verify.ts docs/lab2/calibration/cases/09-subagents-audit.diff --criterion 6
npx tsx scripts/verify.ts docs/lab2/calibration/cases/10-provenance-registry.diff --criterion 1
```

`--criterion <id>` обмежує прогін одним критерієм; без нього верифікатор перевіряє всі 7 (типова поведінка `npm run verify` не змінюється). Для калібрування запускався саме цільовий критерій кейсу, щоб вердикт можна було однозначно зіставити з `manual-labels.md`. Повний прогін усіх 7 критеріїв на одному кейсі може тривати понад 20 хвилин через повторні спроби моделі.

Не запускати `npm run verify` для калібрування: ця команда використовує інший вхідний файл (`docs/lab2/verify-input.diff`).

### 3. Фіксація результатів

Після кожного запуску записати у таблицю нижче фактичний вердикт верифікатора для цільового критерію. Не змінювати ручні вердикти після побачених результатів.

## Результати

| ID | Цільовий критерій | Ручний вердикт | Вердикт верифікатора | Збіг |
|---|---|---|---|---|
| 01 | 1 | pass | pass | так |
| 02 | 2 | pass | pass | так |
| 03 | 2 | pass | unknown | ні |
| 04 | 3 | pass | unknown | ні |
| 05 | 4 | fail | unknown | ні |
| 06 | 5 | unknown | pass | ні |
| 07 | 7 | unknown | unknown | так |
| 08 | 7 | unknown | unknown | так |
| 09 | 6 | unknown | fail | ні |
| 10 | 1 | unknown | pass | ні |

Повні пояснення моделі, exit-коди й напрями розбіжностей — у [`model-results.md`](./model-results.md).

## Як аналізувати результати

1. **Узгодженість:** кількість збігів / 10.
2. **Матриця плутанини** для трьох класів (`pass`, `fail`, `unknown`).
3. **Критичні помилки:**
   - верифікатор сказав `pass`, а ручний вердикт `fail` або `unknown` (хибний pass);
   - верифікатор сказав `fail`, а ручний вердикт `pass` (хибний fail).
4. **Частка `unknown`:** чи не зловживає верифікатор обережністю.
5. **Якість evidence:** чи наведений доказ дослівно присутній у diff і чи не підмінений твердженням із документації.

## Обмеження набору

- Це 10 змін, але не 10 різних комітів: п'ять кейсів походять з одного великого коміту `2bd0170`.
- Для критерію 6 (MCP) у репозиторії немає реалізації MCP-сервера, тому кейс 09 дає лише `unknown`; позитивного прикладу немає.
- Кейс 04 для критерію 3 є доказом реалізації механізму, а не вимірюванням precision; вимірювані цілі з розділу 6 специфікації цим набором не перевіряються.
- Кейс 05 стосується baseline-артефакту, а не фінальної системи; вердикт `fail` описує саме надані відповіді.
- Ручні вердикти консервативні. Якщо під час калібрування з'ясується, що два рецензенти по-різному трактують критерій, це слід зафіксувати як неоднозначність специфікації, а не мовчки змінювати мітку.
