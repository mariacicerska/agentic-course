import { describe, expect, it } from 'vitest';

import {
  assertBudget,
  nsToMs,
  runLogged,
  runPool,
  type Budget,
} from '../src/parallel/pool';

const wideBudget: Budget = {
  maxBranches: 2,
  maxTokens: 1_000_000,
  maxWallMs: 60_000,
};

describe('runPool', () => {
  it('обмежує кількість одночасних гілок заданою шириною', async () => {
    let active = 0;
    let maxActive = 0;

    const tasks = Array.from({ length: 6 }, () => async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return 'ok';
    });

    const outcome = await runPool(tasks, wideBudget, () => 0);

    expect(maxActive).toBe(2);
    expect(outcome.results).toHaveLength(6);
    expect(outcome.stoppedEarly).toBe(false);
  });

  it('ширина 1 виконує гілки послідовно', async () => {
    const order: number[] = [];
    const tasks = [1, 2, 3].map((number) => async () => {
      order.push(number);
      await new Promise((resolve) => setTimeout(resolve, 2));
      return number;
    });

    await runPool(tasks, { ...wideBudget, maxBranches: 1 }, () => 0);

    expect(order).toEqual([1, 2, 3]);
  });

  it('ізолює помилку окремої гілки й не втрачає інші', async () => {
    const tasks = [
      async () => 1,
      async () => {
        throw new Error('збій гілки');
      },
      async () => 3,
    ];

    const outcome = await runPool(tasks, wideBudget, () => 0);

    expect(outcome.results[0]).toBe(1);
    expect(outcome.results[1]).toBeInstanceOf(Error);
    expect((outcome.results[1] as Error).message).toBe('збій гілки');
    expect(outcome.results[2]).toBe(3);
  });

  it('зупиняє запуск нових гілок при вичерпаному бюджеті токенів', async () => {
    let started = 0;
    let spent = 0;

    const tasks = Array.from({ length: 10 }, () => async () => {
      started += 1;
      spent += 100;
      return spent;
    });

    const outcome = await runPool(
      tasks,
      { ...wideBudget, maxBranches: 1, maxTokens: 250 },
      () => spent,
    );

    expect(outcome.stoppedEarly).toBe(true);
    expect(started).toBe(3);
  });

  it('зупиняє запуск нових гілок при вичерпаному часі', async () => {
    let now = 0;
    const tasks = Array.from({ length: 10 }, () => async () => {
      now += 100;
      return now;
    });

    const outcome = await runPool(
      tasks,
      { ...wideBudget, maxBranches: 1, maxWallMs: 250 },
      () => 0,
      () => now,
    );

    expect(outcome.stoppedEarly).toBe(true);
    expect(outcome.results.filter(Boolean)).toHaveLength(3);
  });

  it('повертає порожній результат для порожнього списку', async () => {
    const outcome = await runPool([], wideBudget, () => 0);

    expect(outcome.results).toEqual([]);
    expect(outcome.stoppedEarly).toBe(false);
  });
});

describe('runLogged', () => {
  it('логує старт і завершення з тривалістю та повертає результат', async () => {
    const lines: string[] = [];
    let tick = 100;
    const now = () => {
      tick += 150;
      return tick;
    };

    const result = await runLogged(
      '[width 4] q-01',
      async () => 'ok',
      (line) => lines.push(line),
      now,
    );

    expect(result).toBe('ok');
    expect(lines).toEqual([
      '[width 4] q-01: старт',
      '[width 4] q-01: завершено за 150 мс',
    ]);
  });

  it('логує помилку з повідомленням і пробрасує її далі', async () => {
    const lines: string[] = [];

    await expect(
      runLogged(
        '[width 4] q-02',
        async () => {
          throw new Error('Ollama HTTP 500');
        },
        (line) => lines.push(line),
        () => 0,
      ),
    ).rejects.toThrow('Ollama HTTP 500');

    expect(lines[0]).toBe('[width 4] q-02: старт');
    expect(lines[1]).toContain('[width 4] q-02: помилка');
    expect(lines[1]).toContain('Ollama HTTP 500');
  });

  it('через runPool: помилка однієї гілки логується та ізолюється', async () => {
    const lines: string[] = [];
    const log = (line: string) => lines.push(line);

    const tasks = [
      () => runLogged('[width 2] q-01', async () => 1, log),
      () =>
        runLogged(
          '[width 2] q-02',
          async () => {
            throw new Error('тайм-аут');
          },
          log,
        ),
    ];

    const outcome = await runPool(tasks, wideBudget, () => 0);

    expect(outcome.results[0]).toBe(1);
    expect(outcome.results[1]).toBeInstanceOf(Error);
    expect(lines).toContain('[width 2] q-01: старт');
    expect(lines.some((line) => line.startsWith('[width 2] q-01: завершено'))).toBe(
      true,
    );
    expect(lines.some((line) => line.includes('[width 2] q-02: помилка'))).toBe(
      true,
    );
    expect(lines.some((line) => line.includes('тайм-аут'))).toBe(true);
  });
});

describe('assertBudget', () => {
  it('відхиляє некоректні бюджети', () => {
    expect(() =>
      assertBudget({ ...wideBudget, maxBranches: 0 }),
    ).toThrow();
    expect(() =>
      assertBudget({ ...wideBudget, maxTokens: -1 }),
    ).toThrow();
    expect(() =>
      assertBudget({ ...wideBudget, maxWallMs: 0 }),
    ).toThrow();
  });
});

describe('nsToMs', () => {
  it('переводить наносекунди в мілісекунди', () => {
    expect(nsToMs(1_000_000)).toBe(1);
    expect(nsToMs(1_500_000)).toBe(1.5);
    expect(nsToMs(88_173_255_600)).toBe(88_173.3);
  });

  it('повертає null для відсутнього значення', () => {
    expect(nsToMs(undefined)).toBeNull();
    expect(nsToMs(null)).toBeNull();
    expect(nsToMs(Number.NaN)).toBeNull();
  });
});
