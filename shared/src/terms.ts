// Cálculo provisional de días hábiles sobre el calendario UTC.
// La definición legal definitiva (festivos de Colombia, hora de corte y
// redondeo) está pendiente de Discol/Jurídico; los festivos y plazos se
// parametrizan desde la base de datos, no se escriben en el código.

export type HolidaySet = ReadonlySet<string>;

export function toDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function isBusinessDay(date: Date, holidays: HolidaySet = new Set()): boolean {
  const day = date.getUTCDay();
  return day !== 0 && day !== 6 && !holidays.has(toDateKey(date));
}

/**
 * Suma días hábiles a una fecha conservando la hora. El día de inicio no
 * cuenta: avanzar 1 día hábil desde un viernes lleva al lunes siguiente
 * (si no es festivo).
 */
export function addBusinessDays(
  start: Date,
  businessDays: number,
  holidays: HolidaySet = new Set(),
): Date {
  const result = new Date(start);
  let remaining = Math.max(0, Math.trunc(businessDays));

  while (remaining > 0) {
    result.setUTCDate(result.getUTCDate() + 1);
    if (isBusinessDay(result, holidays)) {
      remaining -= 1;
    }
  }

  return result;
}

/**
 * Resta días hábiles a una fecha conservando la hora. El día de inicio no
 * cuenta y se omiten sábados, domingos y festivos.
 */
export function subtractBusinessDays(
  end: Date,
  businessDays: number,
  holidays: HolidaySet = new Set(),
): Date {
  const result = new Date(end);
  let remaining = Math.max(0, Math.trunc(businessDays));

  while (remaining > 0) {
    result.setUTCDate(result.getUTCDate() - 1);
    if (isBusinessDay(result, holidays)) {
      remaining -= 1;
    }
  }

  return result;
}

/** Cuenta los días hábiles posteriores a `from` hasta `to` (inclusive). */
export function businessDaysBetween(
  from: Date,
  to: Date,
  holidays: HolidaySet = new Set(),
): number {
  if (to.getTime() <= from.getTime()) {
    return 0;
  }

  const cursor = new Date(from);
  let count = 0;

  while (cursor.getTime() < to.getTime()) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    if (isBusinessDay(cursor, holidays)) {
      count += 1;
    }
  }

  return count;
}
