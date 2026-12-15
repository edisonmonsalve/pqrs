import { describe, expect, it } from 'vitest';
import {
  calendarDateSchema,
  createClientSchema,
  createPqrTypeSchema,
  createSlaRuleSchema,
  importHolidaysSchema,
  updateClientSchema,
  updateHolidaySchema,
  updateSlaRuleSchema,
} from './catalogs.js';

const CLIENT_ID = '11111111-1111-4111-8111-111111111111';
const TYPE_ID = '22222222-2222-4222-8222-222222222222';

describe('catalog administration schemas (RF-12)', () => {
  it('normalizes client and PQR type codes to uppercase', () => {
    const client = createClientSchema.parse({ name: 'Acuacar', code: ' acu ' });
    expect(client.code).toBe('ACU');

    const pqrType = createPqrTypeSchema.parse({ code: ' pet ', name: 'Petición' });
    expect(pqrType.code).toBe('PET');
    expect(pqrType.description).toBeUndefined();
  });

  it('requires at least one field on updates', () => {
    expect(updateClientSchema.safeParse({}).success).toBe(false);
    expect(updateSlaRuleSchema.safeParse({}).success).toBe(false);
    expect(updateHolidaySchema.safeParse({}).success).toBe(false);
  });

  it('accepts valid calendar dates and rejects impossible ones', () => {
    expect(calendarDateSchema.safeParse('2026-02-28').success).toBe(true);
    expect(calendarDateSchema.safeParse('2026-02-30').success).toBe(false);
    expect(calendarDateSchema.safeParse('28/02/2026').success).toBe(false);
  });

  it('validates SLA rules: default goal, goal lower than deadline and date range', () => {
    const base = {
      clientId: CLIENT_ID,
      pqrTypeId: TYPE_ID,
      businessDays: 15,
      validFrom: '2026-01-01',
    };

    const parsed = createSlaRuleSchema.parse(base);
    expect(parsed.internalGoalDays).toBe(2);

    expect(createSlaRuleSchema.safeParse({ ...base, internalGoalDays: 15 }).success).toBe(false);
    expect(
      createSlaRuleSchema.safeParse({
        ...base,
        validTo: '2025-12-31',
      }).success,
    ).toBe(false);
    expect(
      createSlaRuleSchema.safeParse({
        ...base,
        internalGoalDays: 3,
        validTo: '2026-12-31',
      }).success,
    ).toBe(true);
  });

  it('validates holiday bulk imports by year and duplicate dates', () => {
    const valid = importHolidaysSchema.safeParse({
      year: 2026,
      holidays: [
        { date: '2026-01-01', name: 'Año Nuevo' },
        { date: '2026-05-01', name: 'Día del Trabajo' },
      ],
    });
    expect(valid.success).toBe(true);

    const wrongYear = importHolidaysSchema.safeParse({
      year: 2026,
      holidays: [{ date: '2025-12-25', name: 'Navidad' }],
    });
    expect(wrongYear.success).toBe(false);

    const duplicated = importHolidaysSchema.safeParse({
      year: 2026,
      holidays: [
        { date: '2026-01-01', name: 'Año Nuevo' },
        { date: '2026-01-01', name: 'Repetido' },
      ],
    });
    expect(duplicated.success).toBe(false);
  });
});
