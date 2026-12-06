import { describe, expect, it } from 'vitest';

import { formatDuration } from './format-duration';

describe('formatDuration', () => {
  it('форматує нуль як 0 мс', () => {
    expect(formatDuration(0)).toBe('0 мс');
  });

  it('для значень менше секунди показує мілісекунди', () => {
    expect(formatDuration(1)).toBe('1 мс');
    expect(formatDuration(999)).toBe('999 мс');
  });

  it('показує кожну одиницю окремо', () => {
    expect(formatDuration(1_000)).toBe('1 с');
    expect(formatDuration(60_000)).toBe('1 хв');
    expect(formatDuration(3_600_000)).toBe('1 год');
    expect(formatDuration(86_400_000)).toBe('1 д');
  });

  it('складає кілька одиниць і пропускає нульові', () => {
    expect(formatDuration(61_000)).toBe('1 хв 1 с');
    expect(formatDuration(3_600_500)).toBe('1 год 500 мс');
    expect(formatDuration(90_061_500)).toBe('1 д 1 год 1 хв 1 с 500 мс');
  });

  it('округлює дробові мілісекунди до цілої', () => {
    expect(formatDuration(0.4)).toBe('0 мс');
    expect(formatDuration(999.6)).toBe('1 с');
    expect(formatDuration(1_000.4)).toBe('1 с');
  });

  it('кидає RangeError для від’ємних, NaN і Infinity', () => {
    expect(() => formatDuration(-1)).toThrow(RangeError);
    expect(() => formatDuration(Number.NaN)).toThrow(RangeError);
    expect(() => formatDuration(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => formatDuration(Number.NEGATIVE_INFINITY)).toThrow(RangeError);
  });
});
