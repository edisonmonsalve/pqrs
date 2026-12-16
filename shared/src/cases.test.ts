import { describe, expect, it } from 'vitest';
import {
  canTransition,
  computeCaseRisk,
  isClosedStatus,
  isOpenStatus,
  listCasesQuerySchema,
} from './cases.js';

describe('case state machine', () => {
  it('allows the normal flow', () => {
    expect(canTransition('RADICADA', 'ASIGNADA')).toBe(true);
    expect(canTransition('ASIGNADA', 'EN_GESTION')).toBe(true);
    expect(canTransition('EN_GESTION', 'RESPONDIDA')).toBe(true);
    expect(canTransition('RESPONDIDA', 'CERRADA')).toBe(true);
  });

  it('does not skip states', () => {
    expect(canTransition('RADICADA', 'EN_GESTION')).toBe(false);
    expect(canTransition('ASIGNADA', 'RESPONDIDA')).toBe(false);
    expect(canTransition('CERRADA', 'EN_GESTION')).toBe(false);
  });

  it('requires reopening before working a closed case', () => {
    expect(canTransition('CERRADA', 'REABIERTA')).toBe(true);
    expect(canTransition('REABIERTA', 'EN_GESTION')).toBe(true);
  });

  it('classifies open and closed statuses', () => {
    expect(isOpenStatus('EN_GESTION')).toBe(true);
    expect(isOpenStatus('CERRADA')).toBe(false);
    expect(isClosedStatus('RESPONDIDA')).toBe(true);
  });
});

describe('computeCaseRisk (provisional)', () => {
  const base = {
    status: 'EN_GESTION' as const,
    receivedAt: new Date('2026-01-05T15:00:00.000Z'), // lunes
    internalGoalAt: new Date('2026-01-07T15:00:00.000Z'), // meta interna intermedia
    deadlineAt: new Date('2026-01-26T15:00:00.000Z'),
  };

  it('is null before the risk threshold and for closed cases', () => {
    expect(computeCaseRisk({ ...base, now: new Date('2026-01-05T16:00:00.000Z') })).toBeNull();
    expect(
      computeCaseRisk({ ...base, status: 'CERRADA', now: new Date('2026-02-01T00:00:00.000Z') }),
    ).toBeNull();
  });

  it('flags AT_RISK at 70% of the internal goal window', () => {
    // Elapsed 2/2 días hábiles de la meta al 2026-01-07 16:00 ya pasó la meta;
    // al 2026-01-06 (1 de 2 = 50%) no; con meta de 10 días, 7/10 sí.
    const wide = {
      ...base,
      internalGoalAt: new Date('2026-01-19T15:00:00.000Z'),
      deadlineAt: new Date('2026-01-26T15:00:00.000Z'),
    };
    expect(computeCaseRisk({ ...wide, now: new Date('2026-01-13T15:00:00.000Z') })).toBeNull();
    expect(computeCaseRisk({ ...wide, now: new Date('2026-01-14T15:00:00.000Z') })).toBe('AT_RISK');
  });

  it('flags GOAL_BREACHED after the internal goal and OVERDUE after the deadline', () => {
    expect(computeCaseRisk({ ...base, now: new Date('2026-01-08T15:00:00.000Z') })).toBe(
      'GOAL_BREACHED',
    );
    expect(computeCaseRisk({ ...base, now: new Date('2026-01-27T15:00:00.000Z') })).toBe('OVERDUE');
  });
});

describe('listCasesQuerySchema', () => {
  it('parses the new-emails flag and the activity sort (ADR-038)', () => {
    const parsed = listCasesQuerySchema.parse({
      newEmails: 'true',
      unread: 'false',
      sort: 'activity',
    });
    expect(parsed.newEmails).toBe(true);
    expect(parsed.unread).toBe(false);
    expect(parsed.sort).toBe('activity');
    expect(parsed.page).toBe(1);
  });

  it('rejects unknown sort values', () => {
    expect(() => listCasesQuerySchema.parse({ sort: 'messages' })).toThrow();
  });
});
