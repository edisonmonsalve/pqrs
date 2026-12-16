const dateTimeFormatter = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Bogota',
});

const dateFormatter = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'medium',
  timeZone: 'America/Bogota',
});

const timeFormatter = new Intl.DateTimeFormat('es-CO', {
  timeStyle: 'short',
  timeZone: 'America/Bogota',
});

export function formatDateTime(value: string | null | undefined): string {
  if (!value) {
    return '—';
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : dateTimeFormatter.format(date);
}

export function formatBytes(sizeBytes: number | null | undefined): string {
  if (sizeBytes === null || sizeBytes === undefined) return '—';
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = sizeBytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(1)} ${units[unitIndex]}`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) {
    return '—';
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : dateFormatter.format(date);
}

export function formatTime(value: string | null | undefined): string {
  if (!value) {
    return '—';
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : timeFormatter.format(date);
}

/** Tiempo relativo legible en español («hace 5 min», «hace 2 días»). */
export function formatRelativeTime(value: string | null | undefined, now = Date.now()): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';

  const diffMs = now - date.getTime();
  const absolute = Math.abs(diffMs);
  const minutes = Math.floor(absolute / 60_000);
  const hours = Math.floor(absolute / 3_600_000);
  const days = Math.floor(absolute / 86_400_000);

  let amount: string;
  if (minutes < 1) amount = 'ahora';
  else if (minutes < 60) amount = `hace ${minutes} min`;
  else if (hours < 24) amount = `hace ${hours} h`;
  else if (days === 1) amount = 'ayer';
  else if (days < 7) amount = `hace ${days} días`;
  else if (days < 30) amount = `hace ${Math.floor(days / 7)} sem.`;
  else amount = `hace ${Math.floor(days / 30)} meses`;

  return diffMs < 0 ? `en el futuro (${amount})` : amount;
}

/** Cuenta regresiva al vencimiento: texto corto y tono para la tarjeta. */
export function deadlineCountdown(
  deadlineIso: string | null | undefined,
  now = Date.now(),
): { text: string; overdue: boolean } | null {
  if (!deadlineIso) return null;
  const deadline = new Date(deadlineIso);
  if (Number.isNaN(deadline.getTime())) return null;

  const diffMs = deadline.getTime() - now;
  const absDays = Math.ceil(Math.abs(diffMs) / 86_400_000);
  const absHours = Math.ceil(Math.abs(diffMs) / 3_600_000);

  if (diffMs < 0) {
    return {
      text:
        absDays >= 1
          ? `Vencido hace ${absDays} ${absDays === 1 ? 'día' : 'días'}`
          : `Vencido hace ${absHours} h`,
      overdue: true,
    };
  }
  if (absDays === 0) return { text: 'Vence hoy', overdue: false };
  return {
    text: `Vence en ${absDays} ${absDays === 1 ? 'día' : 'días'}`,
    overdue: false,
  };
}
