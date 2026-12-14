export const CASE_STATUSES = [
  'RADICADA',
  'ASIGNADA',
  'EN_GESTION',
  'RESPONDIDA',
  'CERRADA',
  'REABIERTA',
] as const;

export type CaseStatus = (typeof CASE_STATUSES)[number];

export const CASE_STATUS_LABELS: Record<CaseStatus, string> = {
  RADICADA: 'Radicada',
  ASIGNADA: 'Asignada',
  EN_GESTION: 'En gestión',
  RESPONDIDA: 'Respondida',
  CERRADA: 'Cerrada',
  REABIERTA: 'Reabierta',
};

export const OPEN_CASE_STATUSES = ['RADICADA', 'ASIGNADA', 'EN_GESTION', 'REABIERTA'] as const;

export const CLOSED_CASE_STATUSES = ['RESPONDIDA', 'CERRADA'] as const;

export const CASE_TRANSITIONS: Readonly<Record<CaseStatus, readonly CaseStatus[]>> = {
  RADICADA: ['ASIGNADA'],
  ASIGNADA: ['EN_GESTION'],
  EN_GESTION: ['RESPONDIDA'],
  RESPONDIDA: ['CERRADA', 'REABIERTA'],
  CERRADA: ['REABIERTA'],
  REABIERTA: ['EN_GESTION'],
};

export function canTransition(from: CaseStatus, to: CaseStatus): boolean {
  return CASE_TRANSITIONS[from].includes(to);
}

export function isOpenStatus(status: CaseStatus): boolean {
  return (OPEN_CASE_STATUSES as readonly CaseStatus[]).includes(status);
}

export function isClosedStatus(status: CaseStatus): boolean {
  return (CLOSED_CASE_STATUSES as readonly CaseStatus[]).includes(status);
}
