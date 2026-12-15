import { describe, expect, it } from 'vitest';
import {
  addBusinessDays,
  businessDaysBetween,
  isBusinessDay,
  subtractBusinessDays,
  toDateKey,
} from './terms.js';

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

  it('subtracts business days skipping weekends and holidays', () => {
    // Viernes 2026-01-23 - 1 día hábil = jueves 2026-01-22.
    const friday = new Date('2026-01-23T15:00:00.000Z');
    expect(toDateKey(subtractBusinessDays(friday, 1))).toBe('2026-01-22');

    // Si el jueves es festivo, retrocede hasta el miércoles.
    const holidays = new Set(['2026-01-22']);
    const goal = subtractBusinessDays(friday, 1, holidays);
    expect(toDateKey(goal)).toBe('2026-01-21');
    expect(goal.getUTCHours()).toBe(15);

    // Dos días hábiles desde el lunes 2026-01-05 = jueves 2026-01-01 (saltando fin de semana).
    expect(toDateKey(subtractBusinessDays(new Date('2026-01-05T08:00:00.000Z'), 2))).toBe(
      '2026-01-01',
    );
  });

  it('returns the same instant when subtracting zero days', () => {
    const end = new Date('2026-01-23T10:00:00.000Z');
    expect(subtractBusinessDays(end, 0).getTime()).toBe(end.getTime());
  });

  it('counts business days between two dates', () => {
    const from = new Date('2026-01-02T15:00:00.000Z'); // viernes
    const to = new Date('2026-01-06T15:00:00.000Z'); // martes
    expect(businessDaysBetween(from, to)).toBe(2);
    expect(businessDaysBetween(to, from)).toBe(0);
  });
});
