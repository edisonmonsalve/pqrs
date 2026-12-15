# ADR-026 — Cierre automático al enviar y asignación automática por defecto

- **Estado:** implementado (enmienda a ADR-025)
- **Fecha:** 2026-12-15

## Contexto

ADR-025 automatizó el paso a `RESPONDIDA` al enviar y dejó dos decisiones abiertas: el cierre (`CERRADA`) manual frente al literal de RF-22 («cierra el caso al enviar la respuesta») y la asignación automática apagada por defecto a la espera de validación. La dirección de producto confirmada es **automatizar al máximo**, con la aprobación previa (RF-23) explícitamente pendiente.

## Decisión

1. **`autoCloseOnSend` (defecto activado):** tras un envío SMTP exitoso, el caso pasa directamente a `CERRADA` en el mismo gesto (un único evento `STATUS_CHANGED` con nota automática y `closedAt`), sin pasos intermedios manuales. Es la excepción documentada a la máquina lineal: el envío es el hecho que justifica llegar a cerrada desde cualquier estado abierto. Si el parámetro se apaga en la pantalla de parámetros, se conserva el comportamiento de ADR-025 (solo `RESPONDIDA` cuando la máquina lo permite). La auditoría `RESPONSE_SENT` marca `autoTransitionedTo` con el estado alcanzado.
2. **`autoAssignEnabled` pasa a verdadero por defecto** (esquema y valores por defecto): clasificar un caso sin responsable lo asigna al auxiliar activo con menos casos abiertos, también en la clasificación manual. Los parámetros ya guardados sin el campo reciben el nuevo defecto al parsear; el interruptor sigue disponible en la interfaz para apagarlo.
3. **Reapertura automática si el ciudadano responde a un caso cerrado:** al adjuntar un correo del hilo a un caso `CERRADA`, la ingesta lo pasa a `REABIERTA` (con `reopenedAt`) dentro de la misma transacción, registrado en el evento `EMAIL_RECEIVED` (`autoReopened: true`). Sin esto, el cierre automático perdería respuestas posteriores silenciosamente. La reapertura manual con motivo y permiso `cases:reopen` sigue existiendo para reaperturas sin correo nuevo.
4. **Aprobación previa (RF-23) queda pendiente** por decisión explícita: no se implementa en este ciclo.

## Alternativas descartadas

- **Cierre automático siempre sin interruptor:** el parámetro permite volver a `RESPONDIDA` manual si operación lo prefiere, sin desplegar; la detección de respuestas posteriores (reapertura) hace seguro el defecto activado.
- **Caminar la máquina paso a paso (…→RESPONDIDA→CERRADA con dos eventos):** ruido de auditoría sin información nueva; un solo evento de cierre automático cuenta mejor el hecho.
- **Dejar el caso cerrado cuando responde el ciudadano:** perdería el hilo operativo justo en el caso más común de reapertura real (aclaraciones tras la respuesta).

## Consecuencias

- El camino feliz ya no tiene gestos manuales entre la clasificación y el archivo: clasificar → (asignación automática) → responder → cerrada, todo registrado.
- `RESPONDIDA` como estado estable solo se ve con `autoCloseOnSend` apagado o en casos cerrados a mano antes de esta regla; los indicadores por estado lo reflejan (ADR-015 los cuenta tal cual).
- Reabrir ya no requiere motivo cuando hay correo nuevo del ciudadano (el propio correo es el motivo); el motivo obligatorio sigue para reaperturas manuales sin correo.

## Verificación (2026-12-15)

- Pruebas: envío con cierre automático → `CERRADA` + `autoTransitionedTo: CERRADA` en auditoría; con el parámetro apagado → `RESPONDIDA`; asignación por defecto activa tras clasificar al auxiliar con menos carga.
- En vivo: los parámetros vigentes devuelven `autoAssignEnabled=true` y `autoCloseOnSend=true` (los JSON guardados sin los campos recientes reciben los defectos nuevos).
- Suite completa en verde (29 shared + 126 server).
