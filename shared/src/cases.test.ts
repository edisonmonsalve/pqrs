import { describe, expect, it } from 'vitest';
import { canTransition, isClosedStatus, isOpenStatus } from './cases.js';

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
