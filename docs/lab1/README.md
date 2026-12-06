# Step 10. Інструментування та телеметрія агента

## Мета

Підключити Langfuse та OpenTelemetry для відстеження роботи AI-агента, перегляду використання токенів і вартості запитів.

## Реалізація

Для інструментування використано:
- OpenTelemetry SDK;
- Langfuse;
- інтеграцію Langfuse з Vercel AI SDK;
- `ToolLoopAgent` для виконання агентного циклу.

Інструмент `getTime` повертає поточний час сервера у форматі ISO 8601.

Для агента налаштовано:
- модель `gemini-3.5-flash-lite`;
- інструмент `getTime`;
- обмеження агентного циклу до трьох кроків;
- телеметрію з ідентифікатором функції `lab01-agent`.

## Перевірка роботи

Локальний API endpoint:

`POST http://localhost:3000/api/agent`

Для запуску локального сервера:

```powershell
npm run dev
```

Приклад виклику API:

```powershell
Invoke-RestMethod -Uri http://localhost:3000/api/agent -Method Post -ContentType "application/json" -Body '{"prompt":"Use getTime and return the current server time in ISO format."}'
```

Перевірено три сценарії:

1. Отримання поточного часу за допомогою `getTime`.
2. Обчислення кількості хвилин до півночі.
3. Генерація короткого привітання без використання інструментів.

## Результати в Langfuse

У Langfuse перевірено:
- успішне надходження трас;
- назву трас `invoke_agent gemini-3.5-flash-lite`;
- використання токенів;
- вартість виконання (Cost);
- виклик інструмента `getTime`.

## Скріншоти

### 1. Виклик getTime

![Trace getTime](./traces/trace-getTime.png)

### 2. Обчислення часу до півночі

![Trace midnight](./traces/trace-midnight.png)

### 3. Привітання

![Trace hello](./traces/trace-hello.png)

## Розгортання

Deployment URL: буде додано після розгортання проєкту на Vercel.

