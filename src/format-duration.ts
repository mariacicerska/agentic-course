/**
 * Форматування тривалості для людини.
 *
 * На вході — мілісекунди, на виході — короткий рядок із найбільших одиниць,
 * що відрізняються від нуля: `'1 д 2 год 3 хв 4 с 5 мс'`. Нульові одиниці
 * пропускаються, тому `3_600_000` — це `'1 год'`, а не `'0 д 1 год 0 хв 0 с 0 мс'`.
 */

const MS_PER_SECOND = 1_000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

const UNITS = [
  { label: 'д', ms: MS_PER_DAY },
  { label: 'год', ms: MS_PER_HOUR },
  { label: 'хв', ms: MS_PER_MINUTE },
  { label: 'с', ms: MS_PER_SECOND },
  { label: 'мс', ms: 1 },
] as const;

/**
 * Форматує тривалість у зрозумілий рядок, наприклад `'1 год 30 хв'`.
 *
 * Дробові мілісекунди округлюються до цілої; нульова тривалість після
 * округлення — це `'0 мс'`. Від’ємні значення, `NaN` та `Infinity` не мають
 * сенсу як тривалість, тому кидають `RangeError`, а не тихо повертають нуль.
 */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) {
    throw new RangeError(
      `formatDuration: очікується невід’ємне скінченне число мілісекунд, отримано ${ms}`,
    );
  }

  let rest = Math.round(ms);
  if (rest === 0) {
    return '0 мс';
  }

  const parts: string[] = [];
  for (const unit of UNITS) {
    const value = Math.floor(rest / unit.ms);
    if (value === 0) {
      continue;
    }
    parts.push(`${value} ${unit.label}`);
    rest -= value * unit.ms;
  }

  return parts.join(' ');
}
