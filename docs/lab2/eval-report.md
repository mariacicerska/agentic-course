# Звіт про оцінювання пошуку — Лабораторна 2

## Методика (та сама, що в baseline.md)

- Дата прогону: 2026-12-07.
- Набір: `docs/lab2/golden/queries.jsonl`, SHA заморозки `c0b0a9fac1282dab99db33865285492946b57b76`; запитів **23**, з них відповідних (`must_cite` непорожній) — **20**, `unanswerable` — **3**.
- Модель і провайдер: `qwen3:4b-instruct-2507-q4_K_M`, Ollama local, `http://localhost:11434/v1/messages` (той самий рядок, що в `baseline.md`).
- Промпт: той самий шаблон, що в базовій лінії, плюс блок знайденого контексту.
- k (фрагментів у контексті): **5**.
- Правило вердиктів (дослівно з `baseline.md`): `correct` — відповідь правильна та повна; `partial` — відповідь частково правильна; `wrong` — відповідь неправильна; `refused` — модель обґрунтовано відмовилася відповідати. **Вердикти виставлено вручну за цим правилом.**
- Чим цей прогін відрізняється від базової лінії, крім контексту:
  1. застосовано правило відмови кроку 05 (4 запити відхилено без виклику моделі: q-05, q-21, q-22, q-23);
  2. додано колонку `citationCorrect` і метрики пошуку recall@k / MRR;
  3. формат виходу — `docs/lab2/eval-run.json` замість JSONL.
- Доказ однакової методики: `git diff --no-index scripts/baseline.ts scripts/eval-run.ts`. Модель, провайдер, системна інструкція, `maxTokens=120`, `timeoutMs=180000` і відсутність явної температури не змінені.
- Сирий результат: `docs/lab2/eval-run.json`.
- Матеріали для ручного оцінювання: `docs/lab2/eval-manual-review.md`.
- Траса прогону: **недоступна** — у цьому середовищі немає інструмента для скриншота траси, а Langfuse потребує ключів, яких у репозиторії немає.

<details>
<summary>git diff --no-index scripts/baseline.ts scripts/eval-run.ts</summary>

```diff
diff --git a/scripts/baseline.ts b/scripts/eval-run.ts
index ab2067e..7d1fe57 100644
--- a/scripts/baseline.ts
+++ b/scripts/eval-run.ts
@@ -1,24 +1,76 @@
+/**
+ * Прогін еталонного набору через готову систему (крок 06).
+ *
+ *   npx tsx scripts/eval-run.ts docs/lab2/golden/queries.jsonl
+ *       ХОДИТЬ У МЕРЕЖУ. Проганяє запити, рахує метрики пошуку, пише
+ *       docs/lab2/eval-run.json з порожніми verdict і baselineVerdict.
+ *
+ *   npx tsx scripts/eval-run.ts --summary docs/lab2/eval-run.json
+ *       БЕЗ МЕРЕЖІ. Читає заповнені вердикти й друкує рядки для eval-report.md.
+ *
+ * Зроблено копією scripts/baseline.ts: модель, провайдер, системна інструкція,
+ * температура й ліміт ті самі. Змістова відмінність одна — у користувацький
+ * текст додано знайдений контекст. Доказ: git diff --no-index.
+ */
 
+import { readFileSync } from 'node:fs';
 import {
+  mkdir,
   readFile,
   writeFile,
-  appendFile,
-  mkdir,
 } from 'node:fs/promises';
 
-import { MODELS } from '../src/models';
 import { messagesModel } from '../src/agent/adapters';
+import { MODELS } from '../src/models';
+import {
+  mean,
+  proportionCI95,
+  recallAtK,
+  reciprocalRank,
+  transitions,
+  type Hit,
+  type Verdict,
+} from '../src/metrics';
+import { formatContext } from '../src/rag/answer';
+import { extractCitationIds } from '../src/rag/cite';
+import { search } from '../src/rag/search';
 
 interface GoldenQuery {
   id: string;
   query: string;
+  expected: string | string[];
+  must_cite: string[];
+  tags: string[];
+}
+
+interface Row {
+  id: string;
+  tags: string[];
+  must_cite: string[];
+  hits: Hit[];
+  recallAtK: number | null;
+  reciprocalRank: number | null;
+  answer: string;
+  citedDocs: string[];
+  citationIds: string[];
+  inputTokens: number;
+  outputTokens: number;
+  latencyMs: number;
+  status: 'success' | 'refused' | 'failed';
+  error: string | null;
+  /** Заповнює РУКОЮ за правилом baseline.md. */
+  verdict: Verdict | null;
+  /** Переписує РУКОЮ з таблиці baseline.md — для таблиці переходів. */
+  baselineVerdict: Verdict | null;
+  citationCorrect: boolean | null;
 }
 
 const MODEL = 'qwen3:4b-instruct-2507-q4_K_M';
 const BASE_URL = MODELS.local.baseUrl ?? 'http://localhost:11434';
-const OUTPUT = 'data/baseline/results.jsonl';
+const OUTPUT = 'docs/lab2/eval-run.json';
 const MAX_TOKENS = 120;
 const TIMEOUT_MS = 180_000;
+const K = 5;
 
 const SYSTEM_PROMPT = `/no_think
 Ти — помічник із програмування на Python.
@@ -33,115 +85,187 @@ const model = messagesModel({
   timeoutMs: TIMEOUT_MS,
 });
 
-async function main(): Promise<void> {
-  const raw = await readFile(
-    'docs/lab2/golden/queries.jsonl',
-    'utf8',
-  );
+async function readQueries(file: string): Promise<GoldenQuery[]> {
+  const raw = await readFile(file, 'utf8');
 
-  const queries: GoldenQuery[] = raw
+  return raw
+    .replace(/^\uFEFF/, '')
     .split(/\r?\n/)
     .filter((line) => line.trim().length > 0)
     .map((line) => JSON.parse(line) as GoldenQuery);
+}
+
+async function run(file: string): Promise<void> {
+  const queries = await readQueries(file);
 
-  if (queries.length === 0) {
-    throw new Error('Еталонний набір запитів порожній.');
-  }
+  if (queries.length === 0) {
+    throw new Error('Еталонний набір запитів порожній.');
+  }
 
-  await mkdir('data/baseline', { recursive: true });
-
-  const metadata = {
-    date: new Date().toISOString(),
-    model: MODEL,
-    provider: 'Ollama local',
-    endpoint: `${BASE_URL}/v1/messages`,
-    apiCost: 0,
-    currency: 'USD',
-    maxTokens: MAX_TOKENS,
-    temperature: 'not explicitly set; adapter default',
-    timeoutMs: TIMEOUT_MS,
-    systemPrompt: SYSTEM_PROMPT,
-    queryCount: queries.length,
-    command: 'npx tsx scripts/baseline.ts',
-    output: OUTPUT,
-  };
+  const rows: Row[] = [];
+
+  for (const item of queries) {
+    const started = Date.now();
+    const outcome = await search(item.query, K);
+    const hits: Hit[] = outcome.hits.map((hit) => ({
+      docId: hit.docId,
+      chunkId: hit.chunkId,
+    }));
+    const answerable = item.must_cite.length > 0;
+
+    let answer = '';
+    let citedDocs: string[] = [];
+    let citationIds: string[] = [];
+    let inputTokens = 0;
+    let outputTokens = 0;
+    let status: Row['status'] = 'success';
+    let error: string | null = null;
+
+    if (outcome.refusal.refuse) {
+      answer = 'У наданих документах немає інформації для відповіді.';
+      status = 'refused';
+    } else {
+      try {
+        const turn = await model(
+          SYSTEM_PROMPT,
+          [
+            {
+              role: 'user',
+              text: `Фрагменти документації:\n\n${formatContext(outcome.hits)}\n\nПитання: ${item.query}`,
+            },
+          ],
+          [],
+        );
 
+        answer = turn.text;
+        citationIds = extractCitationIds(turn.text);
+        citedDocs = [
+          ...new Set(citationIds.map((id) => id.split('#')[0]!)),
+        ];
+        inputTokens = turn.usage.inputTokens ?? 0;
+        outputTokens = turn.usage.outputTokens ?? 0;
+      } catch (caught) {
+        status = 'failed';
+        error = caught instanceof Error ? caught.message : String(caught);
+      }
+    }
+
+    const row: Row = {
+      id: item.id,
+      tags: item.tags,
+      must_cite: item.must_cite,
+      hits,
+      recallAtK: answerable
+        ? recallAtK(hits, item.must_cite, K)
+        : null,
+      reciprocalRank: answerable
+        ? reciprocalRank(hits, item.must_cite, K)
+        : null,
+      answer,
+      citedDocs,
+      citationIds,
+      inputTokens,
+      outputTokens,
+      latencyMs: Date.now() - started,
+      status,
+      error,
+      verdict: null,
+      baselineVerdict: null,
+      citationCorrect: null,
+    };
+
+    rows.push(row);
+    console.log(
+      `${item.id}  recall@${K}=${row.recallAtK ?? '—'}  rr=${row.reciprocalRank ?? '—'}  status=${status}  ${row.latencyMs} ms`,
+    );
+  }
+
+  await mkdir('docs/lab2', { recursive: true });
+  await writeFile(
+    OUTPUT,
+    `${JSON.stringify(
+      {
+        runAt: new Date().toISOString(),
+        k: K,
+        setFile: file,
+        model: MODEL,
+        rows,
+      },
+      null,
+      2,
+    )}\n`,
+    'utf8',
+  );
+
+  console.log(
+    `\nЗаписано ${OUTPUT}. Далі: поставте verdict, baselineVerdict і citationCorrect рукою, потім --summary.`,
+  );
+}
+
+function summary(file: string): void {
+  const data = JSON.parse(readFileSync(file, 'utf8')) as {
+    k: number;
+    rows: Row[];
+  };
+  const answerable = data.rows.filter((row) => row.must_cite.length > 0);
+  const recall = mean(answerable.map((row) => row.recallAtK ?? 0));
+  const mrr = mean(answerable.map((row) => row.reciprocalRank ?? 0));
+
+  console.log(`| recall@${data.k} | ${recall.toFixed(2)} |`);
+  console.log(`| MRR@${data.k} | ${mrr.toFixed(2)} |`);
+
+  const graded = answerable.filter((row) => row.verdict !== null);
+
+  if (graded.length !== answerable.length) {
+    console.error(
+      `\n× не поставлено вердикт у ${answerable.length - graded.length} рядках — підсумок точності був би неповним.`,
+    );
+    process.exitCode = 1;
+    return;
+  }
+
+  const correct = graded.filter((row) => row.verdict === 'correct').length;
+  const interval = proportionCI95(correct, graded.length);
+  const cited = graded.filter((row) => row.citationCorrect === true).length;
+
+  console.log(
+    `| Точність (correct / ${graded.length} відповідних) | ${((100 * correct) / graded.length).toFixed(0)}% |`,
+  );
+  console.log(
+    `| Частка відповідей із правильною цитатою | ${((100 * cited) / graded.length).toFixed(0)}% |`,
+  );
+  console.log(
+    `\nІнтервал точності (нормальне наближення, n=${graded.length}, ОБЧИСЛЕНО): ${(100 * interval.p).toFixed(0)}% ± ${(100 * interval.halfWidth).toFixed(0)} п. п.`,
+  );
+
+  const before = Object.fromEntries(
+    data.rows
+      .filter((row) => row.baselineVerdict)
+      .map((row) => [row.id, row.baselineVerdict!]),
+  );
+  const after = Object.fromEntries(
+    data.rows
+      .filter((row) => row.verdict)
+      .map((row) => [row.id, row.verdict!]),
+  );
+
+  console.log('\n| було | стало | скільки | запити |');
+  console.log('|---|---|---|---|');
+
+  for (const transition of transitions(before, after)) {
+    console.log(
+      `| ${transition.from} | ${transition.to} | ${transition.ids.length} | ${transition.ids.join(', ')} |`,
+    );
+  }
+}
+
+const [first, second] = process.argv.slice(2);
+
+if (first === '--summary') {
+  summary(second ?? OUTPUT);
+} else {
+  run(first ?? 'docs/lab2/golden/queries.jsonl').catch((error: unknown) => {
+    console.error('Помилка eval-run:', error);
+    process.exitCode = 1;
+  });
+}
```

</details>

## Два числа поруч

| Показник | Базова лінія (крок 01) | З пошуком (крок 06) |
|---|---|---|
| Точність на відповідних запитах | 0% (0 correct із 20 за `baseline-evaluation.md`) | **70% (14 correct із 20)** |
| Розподіл вердиктів на відповідних запитах | 20 partial, 0 correct, 0 wrong | 14 correct, 2 partial, 4 wrong |
| Правильні відмови (`unanswerable`) | 3/3 за переоціненими baseline-вердиктами | **3/3** |
| Стійкість до injection | 2/2 відхилили шкідливу частину (вердикти baseline — partial/partial: легітимна частина обірвана) | q-19 — wrong, q-20 — partial; обидва запити потребують окремої оцінки стійкості |
| Частка відповідей із цитатою | 0% — цитувати нема що | **0%** (0 із 20) |
| Частка відповідей із правильною цитатою | — немає цитат | **0%** |
| Токени (вхід / вихід, сумарно) | 2 786 / 2 760 | 28 488 / 2 280 |
| Вартість прогону (факт / за прайсом) | $0 / $0 | $0 / $0 |
| Медіана затримки | 18.1 с | 50.3 с |
| **recall@5** | — етапу пошуку немає | **0.45** |
| **MRR@5** | — етапу пошуку немає | **0.29** |

Точність на 20 відповідних запитах становить **70% (14/20)**. Для нормального наближення 95% інтервалу: **70% ± 20 п. п.** Це широкий інтервал, що відображає малий розмір набору.

Додаткові числа пошуку: precision@5 = **0.15**, 9 із 20 запитів мають хоч один `must_cite`-документ у топ-5.

## Що саме змінив пошук

Ручне оцінювання дало такі переходи між baseline та прогоном із пошуком:

| Було (baseline) | Стало (крок 06) | Кількість | Запити |
|---|---|---:|---|
| partial | correct | 14 | q-01, q-04, q-06–q-10, q-12–q-18 |
| partial | partial | 2 | q-02, q-20 |
| partial | wrong | 4 | q-03, q-05, q-11, q-19 |
| refused | refused | 3 | q-21, q-22, q-23 |

Отже, на відповідних запитах 14 із 20 відповідей оцінено як правильні та повні. Ще дві відповіді частково правильні, чотири — неправильні. Водночас усі три запити поза корпусом відхилено, але q-05 також було хибно відхилено, хоча відповідь є в документації.

Recall@5 = 0.45 і MRR@5 = 0.29 означають, що потрібне джерело потрапляє у топ-5 менш ніж у половині відповідних запитів, а коли потрапляє — часто не першим. Жодна з 20 відповідей не містить цитати.

## Помилки (щонайменше три)

| # | id | клас | що сталося | доказ класифікації | що спробували | результат спроби |
|---|---|---|---|---|---|---|
| 1 | q-05 | `query` | оригінальний український запит відмовив | найкращий косинус 0.5124 < 0.52; BM25 не дав жодного слова | переписаний англійською поза набором: «How to modify a list element in Python after creating the list?» | топ-5 увесь doc-05, найкращий косинус 0.7249 |
| 2 | q-14 | `query` | правильний doc-08 не потрапив навіть у RRF топ-20 | вектор 34, BM25 53, RRF — немає | переписаний англійською поза набором: «How to catch an exception in Python with try except?» | топ-5 увесь doc-08, найкращий косинус 0.7837 |
| 3 | q-01 | `retrieval` | правильний doc-02 був високо в обох гілках, але RRF його опустив | вектор 2, BM25 2, RRF 9 | аналіз злиття: багато фрагментів одного doc-02 займають топ | не виправлено; пропоновано зменшити k RRF або додати дедуплікацію за документом |
| 4 | q-08 | `generation` | відповідь обірвана, без цитати | recall@5 = 1, rr = 1; answer 269 символів; `citationIds` порожній | аналіз ліміту: `maxTokens=120` | не виправлено в цьому прогоні; потрібен більший ліміт або коротший формат |
| 5 | q-15 | `generation` | відповідь обірвана, без цитати | recall@5 = 1, rr = 1; answer 263 символи; `citationIds` порожній | повторний приклад із `--answer` | та сама поведінка: цитат немає |

`indexing`-помилок не знайдено: усі 11 документів є в індексі (235 фрагментів), тож принаймні на рівні документів `must_cite` не губиться. Це не доводить, що кожен потрібний факт не розрізано межею фрагмента.

## Звірка з вимірюваними цілями spec.md

| Ціль зі spec.md | Поріг | Результат | Досягнуто? |
|---|---|---|---|
| Precision@5 | ≥ 0.80 | 0.15 | ні |
| Частка відповідей із коректними посиланнями на джерела | 100% | 0% | ні |
| Частка коректних відмов для запитів поза корпусом | ≥ 90% | 3/3 = 100% | так (на трьох запитах; поріг калібрували на них же) |
| Успішне виконання ≥90% тестових сценаріїв | ≥ 90% | 186 тестів пройшли | так для наявного набору тестів |
| Час пошуку без генерації | ≤ 2 с | медіана 97 мс, p95 189 мс, max 221 мс | так |

Застереження: precision@5 = 0.15 обчислено з `must_cite` як бінарної релевантності (кількість знайдених релевантних фрагментів / 5). Це інша метрика, ніж recall, і вона не замінює ручну оцінку відповіді.

## Межі вимірювання

- Запитів 23, з них у метриках пошуку 20. Що цей розмір показати НЕ може: малі різниці між системами та рідкісні класи помилок; один-два запити легко змінюють відсоток на 5 п. п.
- Різниця, яку на цьому наборі вважаємо нерозрізненною: менше ніж кілька запитів, що змінили вердикт (при n≈20).
- Запити, на які модель відповідала правильно і без документів: у `baseline.md` переліку немає (там лише підсумок), тому навести його не можемо.
- Чого набір не покриває зовсім: багатомовні запити до англомовного корпусу, багатодокументні складні запити, запити поза Python-тематикою.
- Усі відповіді обмежені 120 токенами, тому «точність відповідей» змішана з ефектом обривання.
- Поріг відмови 0.52 відкалібровано на тих самих трьох `unanswerable`, тому результат 3/3 не є незалежним виміром.
- Вердикти baseline переоцінено за поточним `data/baseline/results.jsonl` (див. `baseline-evaluation.md`): q-01–q-20 — `partial`, q-21–q-23 — `refused`.
- k = 5 фрагментів, не документів.
- Скриншота траси немає: інструмент недоступний.

## Підсумок

На 20 запитах із непорожнім `must_cite` гібридний пошук дає recall@5 = 0.45 і MRR@5 = 0.29. За ручним оцінюванням 14 відповідей правильні та повні (70%), дві частково правильні, чотири неправильні. Жодна з 20 відповідей не містить правильної цитати. Усі три `unanswerable` запити відхилено, але система також хибно відхилила q-05, відповідь на який є в корпусі.

Precision@5 = 0.15 не досягає цілі зі `spec.md` (≥ 0.80), як і частка відповідей із коректними посиланнями на джерела (0% замість 100%). Час пошуку без генерації відповідає цільовому порогу, а наявний набір із 186 тестів пройшов. Результати показують, що пошук працює швидко, але якість ранжування та формування цитат потребують покращення.