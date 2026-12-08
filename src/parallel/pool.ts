/**
 * Пул фіксованої ширини для вимірювання паралельності (крок 07).
 * Без мережі й без файлів: чиста логіка, яку можна тестувати.
 */

export interface Budget {
  /** Максимум гілок, що виконуються одночасно. */
  readonly maxBranches: number;
  /** Стеля токенів на весь прогін: нова гілка не стартує, коли її перетнуто. */
  readonly maxTokens: number;
  /** Стеля часу стіни на весь прогін, мс. */
  readonly maxWallMs: number;
}

export interface PoolOutcome<T> {
  readonly results: (T | Error)[];
  readonly stoppedEarly: boolean;
  readonly wallMs: number;
}

export function assertBudget(budget: Budget): void {
  if (
    !Number.isInteger(budget.maxBranches) ||
    budget.maxBranches < 1
  ) {
    throw new Error('maxBranches має бути цілим числом ≥ 1');
  }

  if (!Number.isFinite(budget.maxTokens) || budget.maxTokens < 0) {
    throw new Error('maxTokens має бути невід’ємним числом');
  }

  if (!Number.isFinite(budget.maxWallMs) || budget.maxWallMs <= 0) {
    throw new Error('maxWallMs має бути додатним числом');
  }
}

/**
 * Пул фіксованої ширини з ізоляцією помилок.
 *
 * Чому не чистий Promise.all: він не обмежує ширину і відкидається на першій
 * помилці, втрачаючи результати гілок, які вже відпрацювали.
 */
export async function runPool<T>(
  tasks: readonly (() => Promise<T>)[],
  budget: Budget,
  spentTokens: () => number,
  now: () => number = () => performance.now(),
): Promise<PoolOutcome<T>> {
  assertBudget(budget);

  const results: (T | Error)[] = new Array(tasks.length);
  const startedAt = now();
  let next = 0;
  let stoppedEarly = false;

  const worker = async (): Promise<void> => {
    while (next < tasks.length) {
      // Правило зупинки перевіряється перед стартом нової гілки, не всередині.
      if (
        spentTokens() >= budget.maxTokens ||
        now() - startedAt >= budget.maxWallMs
      ) {
        stoppedEarly = true;
        return;
      }

      const index = next;
      next += 1;
      const task = tasks[index];

      if (!task) continue;

      try {
        results[index] = await task();
      } catch (error) {
        results[index] =
          error instanceof Error ? error : new Error(String(error));
      }
    }
  };

  const width = Math.max(
    1,
    Math.min(budget.maxBranches, tasks.length),
  );

  await Promise.all(Array.from({ length: width }, worker));

  return {
    results,
    stoppedEarly,
    wallMs: Math.round(now() - startedAt),
  };
}

/**
 * Виконує одну гілку з логуванням ходу: старт, завершення з тривалістю
 * або помилка з повідомленням. Помилку пробрасує далі — її ізолює пул.
 */
export async function runLogged<T>(
  label: string,
  task: () => Promise<T>,
  log: (line: string) => void = console.log,
  now: () => number = () => performance.now(),
): Promise<T> {
  log(`${label}: старт`);
  const startedAt = now();

  try {
    const result = await task();
    log(`${label}: завершено за ${Math.round(now() - startedAt)} мс`);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(
      `${label}: помилка за ${Math.round(now() - startedAt)} мс: ${message}`,
    );
    throw error;
  }
}

/** Наносекунди Ollama → мілісекунди (одне десяткове). */
export function nsToMs(
  nanoseconds: number | undefined | null,
): number | null {
  if (
    typeof nanoseconds !== 'number' ||
    !Number.isFinite(nanoseconds)
  ) {
    return null;
  }

  return Math.round((nanoseconds / 1_000_000) * 10) / 10;
}
