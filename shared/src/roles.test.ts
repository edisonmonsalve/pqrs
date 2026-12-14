import { describe, expect, it } from 'vitest';
import { hasPermission, PERMISSIONS, ROLE_PERMISSIONS } from './roles.js';

describe('role permissions', () => {
  it('gives the administrator every declared permission', () => {
    expect(ROLE_PERMISSIONS.ADMINISTRADOR).toEqual(expect.arrayContaining(PERMISSIONS));
    expect(ROLE_PERMISSIONS.ADMINISTRADOR).toHaveLength(PERMISSIONS.length);
  });

  it('keeps the auditor read-only', () => {
    expect(hasPermission('AUDITOR', 'cases:read')).toBe(true);
    expect(hasPermission('AUDITOR', 'reports:read')).toBe(true);
    expect(hasPermission('AUDITOR', 'cases:reply')).toBe(false);
    expect(hasPermission('AUDITOR', 'admin:users')).toBe(false);
  });

  it('does not allow an auxiliary to assign or configure', () => {
    expect(hasPermission('AUXILIAR', 'cases:reply')).toBe(true);
    expect(hasPermission('AUXILIAR', 'cases:assign')).toBe(false);
    expect(hasPermission('AUXILIAR', 'admin:clients')).toBe(false);
  });

  it('allows a coordinator to assign and reopen but not manage users', () => {
    expect(hasPermission('COORDINADOR', 'cases:assign')).toBe(true);
    expect(hasPermission('COORDINADOR', 'cases:reopen')).toBe(true);
    expect(hasPermission('COORDINADOR', 'admin:users')).toBe(false);
  });
});
