# ADR-025 — Automatización de procesos: alertas tras ingesta, Respondida automática y asignación por carga

- **Estado:** implementado (asignación automática activable, apagada por defecto)
- **Fecha:** 2026-12-15

## Contexto

La dirección de producto es **automatizar al máximo** los procesos de gestión PQR. Tres gestos manuales repetitivos quedaban en el camino feliz:

1. Las alertas de vencimiento solo se generaban con el endpoint manual `POST /cases/alerts/run`; un caso envejecía sin que nadie lo evaluara si no se acordaban de correrlo.
2. Enviar una respuesta exigía un segundo gesto manual (transición a `RESPONDIDA`) que no aporta decisión: si se envió, el caso está respondido.
3. Tras clasificar, había que entrar a asignar a mano, caso por caso, sin criterio de carga visible.

## Decisión

1. **Alertas automáticas tras cada corrida de ingesta** (manual o del worker): `MailIngestService` invoca el puerto de alertas (`CaseService.generateAlerts` con el actor de la corrida — usuario o sistema) al terminar cada corrida, **incluidas las vacías programadas** (salvo el registro de auditoría de la corrida en sí, ADR-021: la evaluación de alertas no escribe `EMAIL_INGEST_RUN` vacío, pero sí su propio `ALERTS_GENERATED` con actor nulo cuando corre el sistema). La deduplicación por caso+umbral hace idempotente la evaluación repetida. Un fallo de alertas nunca invalida la ingesta confirmada (el cursor ya avanzó de forma segura) ni viceversa.
2. **Paso automático a `RESPONDIDA` al enviar:** tras un envío SMTP exitoso, si el estado permite la transición, el caso pasa a `RESPONDIDA` en el mismo gesto (nota automática en el evento; la auditoría `RESPONSE_SENT` lo marca con `autoTransitionedTo`). El **cierre (`CERRADA`) sigue manual**: cerrar es la decisión operativa de fin de gestión (RF-22 se interpreta así por ahora; endurecer a cierre automático queda como decisión explícita pendiente, porque cerraría casos ante un simple envío que el ciudadano puede contradecir con una respuesta).
3. **Asignación automática por menor carga (activable):** parámetro `autoAssignEnabled` dentro de `classification_params` (defecto `false`). Tras clasificar —manual o automático— un caso sin responsable, se asigna al usuario activo asignable con menos casos abiertos (desempate por el orden del listado de asignables), con motivo «Asignación automática por menor carga» y `assignmentOrigin: AUTO` en la auditoría. Nunca rompe la clasificación: sin candidatos o ante un fallo, el caso queda clasificado y asignable a mano. Para que el sistema pueda ser el asignador, `case_assignments.assigned_by_id` pasó a nullable (migración `0006`, FK `set null`).
4. **Interruptor en la misma pestaña** Administración → Catálogos → Clasificación automática, junto a los parámetros de RF-07 (ADR-019).

## Alternativas descartadas

- **Cierre automático al enviar (RF-22 literal):** «cierra el caso al enviar la respuesta» puede leerse como cierre en `CERRADA`; se adopta el paso automático a `RESPONDIDA` (que es el estado que el envío realmente significa) y se deja el cierre como decisión humana de fin de gestión, a confirmar con operación.
- **Evaluador de alertas con cron propio:** duplica el ciclo del worker de ingesta; encadenarlo a cada corrida reutiliza el único intervalo configurado y la misma visibilidad de fallos.
- **Asignación automática siempre activa:** cambiaría el reparto sin opt-in del coordinador; queda detrás del interruptor hasta que operación valide el criterio (menor carga abierta) en uso real.

## Consecuencias

- Los vencimientos se detectan solos en cada sincronización del buzón, sin depender de que alguien ejecute el endpoint de alertas.
- Enviar una respuesta deja el caso correctamente en `RESPONDIDA` sin doble gesto; la transición manual a ese estado queda para casos sin envío por plataforma (p. ej. respuesta por fuera, que deberá justificarse en la nota).
- La asignación automática es transparente y reversible a mano (reasignar sigue siendo un gesto).

## Verificación (2026-12-15)

- Pruebas: corrida programada vacía ejecuta alertas una vez y un fallo de alertas no invalida la ingesta; envío exitoso mueve solo a `RESPONDIDA` y repetir la transición manual conflicta; clasificación con el interruptor activo asigna al auxiliar con menos abiertos (`CASE_ASSIGNED` origen `AUTO`), y sin el interruptor no asigna.
- Migración `0006` aplicada: `case_assignments.assigned_by_id` nullable con FK `ON DELETE SET NULL`.
- Suite completa en verde (29 shared + 125 server).
