import { describe, expect, it } from 'vitest';
import { addBusinessDays, businessDaysBetween, isBusinessDay, toDateKey } from './terms.js';

describe('business day calculation (provisional, UTC)', () => {
  it('skips weekends', () => {
    // Viernes 2026-01-02 + 1 día hábil = lunes 2026-01-05.
    const result = addBusinessDays(new Date('2026-01-02T15:00:00.000Z'), 1);
    expect(toDateKey(result)).toBe('2026-01-05');
    expect(result.getUTCHours()).toBe(15);
  });

  it('skips holidays provided as YYYY-MM-DD set', () => {
    const holidays = new Set(['2026-01-05']);
    const result = addBusinessDays(new Date('2026-01-02T15:00:00.000Z'), 1, holidays);
    expect(toDateKey(result)).toBe('2026-01-06');
    expect(isBusinessDay(new Date('2026-01-05T10:00:00.000Z'), holidays)).toBe(false);
  });

  it('returns the same instant when adding zero days', () => {
    const start = new Date('2026-01-03T10:00:00.000Z'); // sábado
    expect(addBusinessDays(start, 0).getTime()).toBe(start.getTime());
  });

  it('counts business days between two dates', () => {
    const from = new Date('2026-01-02T15:00:00.000Z'); // viernes
    const to = new Date('2026-01-06T15:00:00.000Z'); // martes
    expect(businessDaysBetween(from, to)).toBe(2);
    expect(businessDaysBetween(to, from)).toBe(0);
  });
});
