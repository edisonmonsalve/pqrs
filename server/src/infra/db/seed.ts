import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { env } from '../../config/env.js';
import { Argon2PasswordHasher } from '../security/password.js';
import { closeDb, db } from './client.js';
import { clients, pqrTypes, responseTemplates, settings, slaRules, users } from './schema.js';

const DEFAULT_SETTINGS: ReadonlyArray<readonly [string, unknown]> = [
  ['internal_goal_days', 2],
  ['alert_thresholds', [70, 100]],
  ['radicado_format', '{prefix}-{year}-{seq:6}'],
  ['timezone', 'America/Bogota'],
];

async function seedAdmin(): Promise<void> {
  const email = env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = env.SEED_ADMIN_PASSWORD;

  if (!email || !password) {
    throw new Error(
      'Define SEED_ADMIN_EMAIL y SEED_ADMIN_PASSWORD para crear el usuario administrador inicial',
    );
  }

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (existing.length > 0) {
    console.log(`El administrador ${email} ya existe; no se modifica.`);
    return;
  }

  await db.insert(users).values({
    id: randomUUID(),
    email,
    passwordHash: await new Argon2PasswordHasher().hash(password),
    fullName: 'Administrador Discol',
    role: 'ADMINISTRADOR',
    active: true,
  });

  console.log(`Administrador inicial creado: ${email}`);
}

async function seedSettings(): Promise<void> {
  for (const [key, value] of DEFAULT_SETTINGS) {
    const existing = await db
      .select({ key: settings.key })
      .from(settings)
      .where(eq(settings.key, key))
      .limit(1);

    if (existing.length === 0) {
      await db.insert(settings).values({ key, valueJson: value });
      console.log(`Configuración inicial creada: ${key}`);
    }
  }
}

// Datos de referencia provisionales hasta validarlos con Discol (decisiones 1-2 de la revisión).
const DEFAULT_CLIENTS: ReadonlyArray<readonly [string, string]> = [
  ['ACU', 'Acuacar'],
  ['SUR', 'Surtigas'],
];

const DEFAULT_PQR_TYPES: ReadonlyArray<readonly [string, string]> = [
  ['PET', 'Petición'],
  ['QUE', 'Queja'],
  ['REC', 'Reclamo'],
  ['SUG', 'Sugerencia'],
  ['DEN', 'Denuncia'],
];

async function seedReferenceData(): Promise<Map<string, string>> {
  const clientIds = new Map<string, string>();

  for (const [code, name] of DEFAULT_CLIENTS) {
    const existing = await db
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.code, code))
      .limit(1);
    const id = existing[0]?.id ?? randomUUID();
    if (existing.length === 0) {
      await db.insert(clients).values({ id, name, code });
      console.log(`Cliente inicial creado: ${name} (${code})`);
    }
    clientIds.set(code, id);
  }

  const typeIds = new Map<string, string>();

  for (const [code, name] of DEFAULT_PQR_TYPES) {
    const existing = await db
      .select({ id: pqrTypes.id })
      .from(pqrTypes)
      .where(eq(pqrTypes.code, code))
      .limit(1);
    const id = existing[0]?.id ?? randomUUID();
    if (existing.length === 0) {
      await db.insert(pqrTypes).values({ id, name, code });
      console.log(`Tipo de PQR inicial creado: ${name} (${code})`);
    }
    typeIds.set(code, id);
  }

  // Regla SLA provisional: 15 días hábiles, meta interna de 2 días (parámetro de settings).
  for (const clientId of clientIds.values()) {
    for (const pqrTypeId of typeIds.values()) {
      const existing = await db
        .select({ id: slaRules.id })
        .from(slaRules)
        .where(
          and(
            eq(slaRules.clientId, clientId),
            eq(slaRules.pqrTypeId, pqrTypeId),
            eq(slaRules.validFrom, '2026-01-01'),
          ),
        )
        .limit(1);
      if (existing.length === 0) {
        await db.insert(slaRules).values({
          id: randomUUID(),
          clientId,
          pqrTypeId,
          businessDays: 15,
          internalGoalDays: 2,
          validFrom: '2026-01-01',
        });
      }
    }
  }
  console.log('Reglas SLA provisionales verificadas (15 días hábiles).');
  return typeIds;
}

const SIGNATURE = `Cordialmente,

Equipo de Gestión de PQR
Discol S.A.S.`;

interface TemplateSeed {
  name: string;
  typeCode: string | null;
  subject: string;
  body: string;
}

// Textos corporativos v1 (ADR-027): base profesional para que operación los
// revise y ajuste desde Administración → Catálogos → Plantillas. Los
// marcadores [[...]] se completan antes de enviar.
const DEFAULT_TEMPLATES: TemplateSeed[] = [
  {
    name: 'Acuse de recibo — confirmación de radicación',
    typeCode: null,
    subject: 'Confirmación de recepción de su solicitud {{tipo}} — Radicado {{radicado}}',
    body: `Estimado(a) {{nombre}}:

Reciba un cordial saludo. Confirmamos la recepción de su solicitud ante Discol S.A.S., en gestión de las PQR de {{cliente}}.

Radicado: {{radicado}}
Tipo de solicitud: {{tipo}}
Fecha de recepción: {{fecha}}
Asunto registrado: {{asunto}}
Fecha límite de respuesta: {{fechaLimite}}

Su caso ya se encuentra registrado y será atendido dentro del plazo legal indicado. Si requiere aportar información adicional, le agradecemos responder a este mismo correo conservando el número de radicado.

${SIGNATURE}`,
  },
  {
    name: 'Respuesta a petición de información',
    typeCode: 'PET',
    subject: 'Respuesta a su petición {{radicado}}',
    body: `Estimado(a) {{nombre}}:

Reciba un cordial saludo. En atención a su petición radicada con el No. {{radicado}} del {{fecha}}, relacionada con «{{asunto}}», nos permitimos informarle lo siguiente:

[[Describa aquí la respuesta de fondo, con los datos o documentos que el peticionario solicitó.]]

[[Si aplica, indique los pasos a seguir o los canales para continuar con el trámite.]]

Agradecemos su confianza. Quedamos atentos a cualquier aclaración adicional a través de este mismo canal, conservando su radicado.

${SIGNATURE}`,
  },
  {
    name: 'Respuesta a queja',
    typeCode: 'QUE',
    subject: 'Respuesta a su queja {{radicado}}',
    body: `Estimado(a) {{nombre}}:

Reciba un cordial saludo. Lamentamos los inconvenientes que motivaron su queja radicada con el No. {{radicado}} del {{fecha}}, relacionada con «{{asunto}}».

Su caso fue registrado y trasladado al área responsable para su revisión prioritaria. [[Detalle aquí las verificaciones realizadas y las acciones adoptadas o en curso.]]

Le daremos respuesta de fondo dentro del plazo legal, a más tardar el {{fechaLimite}}. Si considera que la respuesta no resuelve su inconformidad, puede responder a este correo conservando su radicado y revisaremos nuevamente su caso.

Ofrecemos disculpas por las molestias ocasionadas.

${SIGNATURE}`,
  },
  {
    name: 'Respuesta a reclamo',
    typeCode: 'REC',
    subject: 'Respuesta a su reclamo {{radicado}}',
    body: `Estimado(a) {{nombre}}:

Reciba un cordial saludo. Confirmamos la recepción de su reclamo radicado con el No. {{radicado}} del {{fecha}}, relacionado con «{{asunto}}».

Su reclamo se encuentra en análisis por el área correspondiente, con fecha límite de respuesta el {{fechaLimite}}. [[Detalle aquí el resultado de la revisión y, si aplica, los ajustes, notas crédito o acciones tomadas.]]

Si requiere aportar soportes adicionales, puede responder a este mismo correo conservando su radicado para que se incorporen a su caso.

Agradecemos su comprensión mientras concluimos la revisión.

${SIGNATURE}`,
  },
  {
    name: 'Respuesta a sugerencia',
    typeCode: 'SUG',
    subject: 'Agradecimiento por su sugerencia {{radicado}}',
    body: `Estimado(a) {{nombre}}:

Reciba un cordial saludo. Agradecemos su sugerencia registrada con el radicado No. {{radicado}} del {{fecha}}: «{{asunto}}».

Su aporte fue trasladado al área correspondiente para su evaluación dentro de nuestro proceso de mejora continua. [[Si aplica, indique aquí cualquier acción tomada o prevista con ocasión de su sugerencia.]]

Gracias por contribuir con la calidad del servicio.

${SIGNATURE}`,
  },
  {
    name: 'Respuesta a denuncia',
    typeCode: 'DEN',
    subject: 'Confirmación de recepción de su denuncia {{radicado}}',
    body: `Estimado(a) {{nombre}}:

Reciba un cordial saludo. Confirmamos la recepción de su denuncia radicada con el No. {{radicado}} del {{fecha}}.

Su información será tratada con reserva y trasladada a la instancia competente para su valoración, dentro del plazo legal que vence el {{fechaLimite}}. Por la naturaleza reservada de este tipo de trámites, la información que podamos compartir sobre el resultado puede ser limitada.

Si cuenta con soportes adicionales, puede remitirlos respondiendo a este correo conservando su radicado.

${SIGNATURE}`,
  },
];

async function seedResponseTemplates(typeIds: Map<string, string>): Promise<void> {
  for (const template of DEFAULT_TEMPLATES) {
    const existing = await db
      .select({ id: responseTemplates.id })
      .from(responseTemplates)
      .where(eq(responseTemplates.name, template.name))
      .limit(1);
    if (existing.length > 0) continue;

    await db.insert(responseTemplates).values({
      id: randomUUID(),
      clientId: null,
      pqrTypeId: template.typeCode ? (typeIds.get(template.typeCode) ?? null) : null,
      name: template.name,
      subject: template.subject,
      body: template.body,
      active: true,
    });
    console.log(`Plantilla inicial creada: ${template.name}`);
  }
}

try {
  await seedAdmin();
  await seedSettings();
  const typeIds = await seedReferenceData();
  await seedResponseTemplates(typeIds);
  console.log('Semilla completada.');
} catch (error) {
  console.error('No fue posible ejecutar la semilla', error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
