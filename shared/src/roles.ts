export const ROLES = ['AUXILIAR', 'COORDINADOR', 'ADMINISTRADOR', 'AUDITOR'] as const;

export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  AUXILIAR: 'Auxiliar',
  COORDINADOR: 'Coordinador',
  ADMINISTRADOR: 'Administrador',
  AUDITOR: 'Auditor',
};

export const PERMISSIONS = [
  'cases:read',
  'cases:create',
  'cases:assign',
  'cases:transition',
  'cases:reply',
  'cases:note',
  'cases:reopen',
  'cases:export',
  'reports:read',
  'audit:read',
  'admin:clients',
  'admin:types',
  'admin:sla',
  'admin:holidays',
  'admin:users',
  'admin:templates',
  'admin:classification',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const AUXILIAR_PERMISSIONS = [
  'cases:read',
  'cases:create',
  'cases:transition',
  'cases:reply',
  'cases:note',
] as const satisfies readonly Permission[];

const COORDINADOR_PERMISSIONS = [
  ...AUXILIAR_PERMISSIONS,
  'cases:assign',
  'cases:reopen',
  'cases:export',
  'reports:read',
  'audit:read',
] as const satisfies readonly Permission[];

const ADMINISTRADOR_PERMISSIONS = PERMISSIONS;

const AUDITOR_PERMISSIONS = [
  'cases:read',
  'cases:export',
  'reports:read',
  'audit:read',
] as const satisfies readonly Permission[];

export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  AUXILIAR: AUXILIAR_PERMISSIONS,
  COORDINADOR: COORDINADOR_PERMISSIONS,
  ADMINISTRADOR: ADMINISTRADOR_PERMISSIONS,
  AUDITOR: AUDITOR_PERMISSIONS,
};

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

export function permissionsFor(role: Role): readonly Permission[] {
  return ROLE_PERMISSIONS[role];
}

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
