# Especificación de requisitos (ERS): Plataforma PQR — Discol SAS

Versión 0.1 (borrador) | 14 de diciembre de 2026 | Preparado por: Edison | Clientes atendidos: Acuacar, Surtigas

## 1. Introducción

**Propósito.** Definir qué debe hacer la plataforma PQR de Discol SAS, con qué calidad y bajo qué reglas, como base para el diseño, la construcción, las pruebas y la aceptación.

**Objetivo del producto.** Automatizar la gestión de PQR que llegan por correo: registrarlas, calcular términos, asignarlas, responderlas desde la plataforma y demostrar el cumplimiento con trazabilidad verificable.

**Alcance (incluye):** ingesta de correo, radicación, cálculo de términos, asignación, respuesta y envío desde la plataforma, trazabilidad, alertas, tablero e informes.

**Fuera de alcance (primera versión):** portal público para ciudadanos, WhatsApp, chatbot, integración directa con el ERP.

**Definiciones.**

| Término      | Significado                                                       |
| ------------ | ----------------------------------------------------------------- |
| PQR          | Petición, queja o reclamo                                         |
| Radicado     | Identificador único del caso, por cliente                         |
| Fecha límite | Fecha en que se causa la multa si el caso no se responde          |
| Meta interna | Fecha límite menos 2 días; es la fecha que el equipo debe cumplir |
| SLA          | Acuerdo de nivel de servicio (plazo de respuesta)                 |
| Evento       | Registro inmodificable de una acción sobre un caso                |

**Normas de referencia (a validar con jurídico):** Ley 142 de 1994 (servicios públicos domiciliarios), Ley 1755 de 2015, Ley 1581 de 2012 (protección de datos personales).

## 2. Descripción general

**Situación actual.** Los casos llegan al correo y se llevan en una hoja de cálculo, sin cálculo automático de términos, sin trazabilidad y con informe mensual manual.

**Contexto técnico.**

- Proveedor de correo: DreamHost (acceso por IMAP para leer y SMTP para enviar; host y puertos se confirman en el panel).
- Stack: Express + TypeScript, React + TypeScript + Ant Design, MariaDB/PostgreSQL, Docker.
- Desarrollo profesional con repositorio Git y control de versiones.

**Supuestos.** Los correos de Acuacar mantienen un formato de campos etiquetados (póliza, nombre, documento, teléfono, dirección, descripción). El correo de Surtigas debe analizarse aparte.

**Restricciones.** Datos personales sensibles (Ley 1581); términos legales y contractuales; el envío de correo depende de los límites y la reputación del dominio en DreamHost.

## 3. Interesados y usuarios

| Rol                         | Necesidad principal                                                               |
| --------------------------- | --------------------------------------------------------------------------------- |
| Auxiliar                    | Recibir casos ya registrados, ver su plazo y responder sin salir de la plataforma |
| Coordinador                 | Asignar, reasignar, vigilar casos en riesgo y la carga del equipo                 |
| Administrador               | Parametrizar clientes, tipos, plazos, plantillas, usuarios                        |
| Auditor / Gerencia          | Consultar trazabilidad e informes de cumplimiento, solo lectura                   |
| Cliente (Acuacar, Surtigas) | Recibir respuestas a tiempo e informes de cumplimiento                            |
| Jurídico                    | Validar plazos y textos de respuesta                                              |

## 4. Reglas de negocio

| ID    | Regla                                                                                                                           |
| ----- | ------------------------------------------------------------------------------------------------------------------------------- |
| RN-01 | El plazo de cada caso depende del cliente y del tipo de PQR, y se parametriza sin tocar código.                                 |
| RN-02 | La meta interna es la fecha límite de multa menos 2 días (valor parametrizable). Las alertas se calculan sobre la meta interna. |
| RN-03 | Los plazos se cuentan en días hábiles, excluyendo sábados, domingos y festivos de Colombia.                                     |
| RN-04 | Todo caso tiene un solo responsable a la vez.                                                                                   |
| RN-05 | El término corre desde la fecha del encabezado Date del correo recibido, no desde la fecha de registro.                         |
| RN-06 | Los eventos no se editan ni se borran. Una corrección se registra como un evento nuevo.                                         |
| RN-07 | Un caso solo se cierra con una respuesta enviada y registrada.                                                                  |
| RN-08 | Un caso reabierto conserva su radicado y su historial.                                                                          |
| RN-09 | Un correo ya procesado (mismo Message-ID) no crea un caso duplicado.                                                            |

## 5. Requisitos funcionales

Prioridad con MoSCoW: **M** debe, **S** debería, **C** podría. Cada requisito se verifica con los criterios de la sección 8.

### 5.1 Ingesta de correo

| ID    | Requisito                                                                                                                | Prior. |
| ----- | ------------------------------------------------------------------------------------------------------------------------ | ------ |
| RF-01 | El sistema lee periódicamente por IMAP los buzones configurados (por ejemplo pqr y los de los auxiliares).               | M      |
| RF-02 | Un correo nuevo crea un caso; un correo que responde a un hilo existente (In-Reply-To, References) se agrega a ese caso. | M      |
| RF-03 | El sistema extrae los campos etiquetados del cuerpo y marca como faltantes los vacíos.                                   | M      |
| RF-04 | La fecha de recepción del caso es la del encabezado Date del correo.                                                     | M      |
| RF-05 | El sistema evita duplicados usando el Message-ID.                                                                        | M      |
| RF-06 | El sistema guarda el correo original (.eml) y los adjuntos como evidencia.                                               | S      |
| RF-07 | Si no se identifica cliente o tipo, el caso va a una bandeja "por clasificar".                                           | M      |

### 5.2 Radicación y términos

| ID    | Requisito                                                                                      | Prior. |
| ----- | ---------------------------------------------------------------------------------------------- | ------ |
| RF-08 | Asigna un radicado único por cliente, con formato configurable (por ejemplo ACU-2026-000123).  | M      |
| RF-09 | Calcula la fecha límite según cliente y tipo, en días hábiles con calendario de festivos.      | M      |
| RF-10 | Calcula la meta interna (fecha límite menos 2 días).                                           | M      |
| RF-11 | Envía alertas al 70 % y al 100 % de la meta interna y marca el caso como vencido al superarla. | M      |
| RF-12 | Permite administrar clientes, tipos de PQR, plazos y festivos sin cambios de código.           | M      |

### 5.3 Gestión de casos

| ID    | Requisito                                                                                                              | Prior. |
| ----- | ---------------------------------------------------------------------------------------------------------------------- | ------ |
| RF-13 | Asigna un responsable único; la reasignación exige un motivo.                                                          | M      |
| RF-14 | Maneja los estados Radicada, Asignada, En gestión, Respondida, Cerrada, Reabierta y solo permite transiciones válidas. | M      |
| RF-15 | La bandeja ordena por urgencia y filtra por cliente, estado, tipo y responsable.                                       | M      |
| RF-16 | Permite notas internas por caso.                                                                                       | S      |
| RF-17 | Permite reabrir un caso con motivo.                                                                                    | S      |

### 5.4 Respuesta desde la plataforma (prioridad del proyecto)

| ID    | Requisito                                                                                                                               | Prior. |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| RF-18 | El auxiliar redacta y envía la respuesta desde la plataforma por SMTP, dentro del mismo hilo y a los destinatarios del correo original. | M      |
| RF-19 | Plantillas de respuesta por tipo, con variables (radicado, nombre, póliza).                                                             | S      |
| RF-20 | Registra cada envío: fecha, destinatarios, resultado y copia del mensaje.                                                               | M      |
| RF-21 | Reintenta envíos fallidos y alerta si no se logra entregar.                                                                             | S      |
| RF-22 | Cierra el caso al enviar la respuesta.                                                                                                  | M      |
| RF-23 | Flujo opcional de aprobación del coordinador antes de enviar, activable por tipo.                                                       | C      |

### 5.5 Trazabilidad

| ID    | Requisito                                                                                             | Prior. |
| ----- | ----------------------------------------------------------------------------------------------------- | ------ |
| RF-24 | Registra en una tabla de solo inserción cada acción: usuario, acción, fecha, valores antes y después. | M      |
| RF-25 | Muestra la línea de tiempo de cada caso.                                                              | M      |
| RF-26 | Encadena los eventos con hash para detectar alteraciones.                                             | C      |

### 5.6 Informes y tablero

| ID    | Requisito                                                                                                                | Prior. |
| ----- | ------------------------------------------------------------------------------------------------------------------------ | ------ |
| RF-27 | Tablero con cumplimiento, casos en riesgo, vencidos, tiempo medio y carga por auxiliar.                                  | S      |
| RF-28 | Informe mensual de cumplimiento por cliente en PDF y Excel, con formato configurable (no hay formato exigido por ahora). | M      |
| RF-29 | Exporta listados filtrados a Excel.                                                                                      | S      |

### 5.7 Administración y datos

| ID    | Requisito                                                                          | Prior. |
| ----- | ---------------------------------------------------------------------------------- | ------ |
| RF-30 | Autenticación y roles: Auxiliar, Coordinador, Administrador, Auditor.              | M      |
| RF-31 | Gestión de usuarios (crear, desactivar, cambiar rol).                              | M      |
| RF-32 | Importa el histórico de la hoja de cálculo actual marcando su origen como migrado. | S      |

## 6. Requisitos no funcionales

| ID     | Categoría        | Requisito                                                                                                                                              |
| ------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| RNF-01 | Seguridad        | Contraseñas con hash (argon2 o bcrypt), sesiones con token de vida corta, HTTPS obligatorio, control de acceso por rol en cada endpoint.               |
| RNF-02 | Seguridad        | Credenciales y claves solo en variables de entorno o gestor de secretos; nunca en el repositorio.                                                      |
| RNF-03 | Datos personales | Cumplimiento de la Ley 1581: aviso de privacidad, acceso por rol, registro de consultas a datos sensibles y política de retención.                     |
| RNF-04 | Fiabilidad       | La ingesta es idempotente: reprocesar un correo no genera duplicados ni pierde casos.                                                                  |
| RNF-05 | Rendimiento      | Un correo se refleja como caso en 5 minutos o menos; la bandeja carga en menos de 2 segundos con 10.000 casos (valores a validar).                     |
| RNF-06 | Disponibilidad   | Respaldo diario de la base de datos y de archivos, con restauración probada.                                                                           |
| RNF-07 | Auditabilidad    | Ningún usuario, ni siquiera el administrador, puede modificar o borrar eventos desde la aplicación.                                                    |
| RNF-08 | Usabilidad       | Interfaz en español, contraste AA, uso completo con teclado, plazo restante visible en toda lista de casos.                                            |
| RNF-09 | Mantenibilidad   | Código tipado, lint y formato automáticos, pruebas automatizadas, módulos separados (ingesta, términos, correo, trazabilidad).                         |
| RNF-10 | Observabilidad   | Logs estructurados, verificación de salud del servicio y alertas si la ingesta o el envío dejan de funcionar.                                          |
| RNF-11 | Portabilidad     | Despliegue con Docker y configuración por entorno (desarrollo, pruebas, producción).                                                                   |
| RNF-12 | Entregabilidad   | El envío desde la plataforma usa un remitente del dominio de Discol con SPF, DKIM y DMARC configurados, para evitar que las respuestas lleguen a spam. |

## 7. Interfaces externas

- **Correo entrante:** IMAP del proveedor (DreamHost). Lectura por sondeo periódico; se evalúa IDLE.
- **Correo saliente:** SMTP del proveedor, con autenticación. Verificar límites de envío por hora y por día.
- **Calendario de festivos:** tabla propia, cargada por año y editable.
- **ERP (fase futura):** solo lectura; por definir con Discol.

## 8. Criterios de aceptación (ejemplos)

**RF-04 y RN-05: fecha de recepción**

- Dado un correo con encabezado Date del viernes 07:14
- Cuando el sistema lo procesa el lunes
- Entonces la fecha de recepción del caso es el viernes 07:14 y el plazo corre desde ahí.

**RF-09 y RF-10: términos**

- Dado un tipo con plazo de N días hábiles y un festivo intermedio
- Cuando se radica el caso
- Entonces la fecha límite excluye sábados, domingos y festivos, y la meta interna es esa fecha menos 2 días.

**RF-05: duplicados**

- Dado un correo ya registrado
- Cuando la ingesta lo lee de nuevo
- Entonces no se crea un caso nuevo ni se altera el existente.

**RF-18 y RF-20: respuesta**

- Dado un caso asignado con respuesta redactada
- Cuando el auxiliar pulsa Enviar
- Entonces el correo sale en el mismo hilo, queda registrado el envío con su resultado y el caso pasa a Respondida.

**RF-24 y RNF-07: trazabilidad**

- Dado cualquier cambio de estado o de responsable
- Cuando se guarda
- Entonces se inserta un evento con usuario, fecha y valores antes y después, y no existe forma de editarlo desde la aplicación.

## 9. Matriz de trazabilidad (objetivo, requisitos, verificación)

| Objetivo                        | Requisitos                   | Verificación                                      |
| ------------------------------- | ---------------------------- | ------------------------------------------------- |
| Dejar de registrar casos a mano | RF-01 a RF-07                | Pruebas de integración con correos de ejemplo     |
| Cumplir términos                | RF-09 a RF-12, RN-01 a RN-03 | Pruebas unitarias de cálculo con festivos         |
| Automatizar respuestas          | RF-18 a RF-23, RNF-12        | Prueba de envío en pruebas + revisión de SPF/DKIM |
| Demostrar gestión               | RF-24 a RF-26, RNF-07        | Prueba de inmutabilidad + revisión de auditoría   |
| Informe de cumplimiento         | RF-27 a RF-29                | Comparar contra el cálculo manual de un mes       |

Cada requisito tendrá un identificador que se cita en el issue, la rama, el commit y la prueba que lo cubre.

## 10. Gestión de requisitos

- **Priorización:** MoSCoW, revisada al inicio de cada versión.
- **Backlog:** un issue por requisito o historia, con ID (RF-xx), criterios de aceptación y etiqueta de versión.
- **Definición de listo:** requisito con criterios de aceptación, prioridad y dependencias claras.
- **Definición de terminado:** código revisado, pruebas pasando, migraciones incluidas, documentación actualizada, criterios verificados.
- **Cambios:** todo cambio de requisito se registra en el issue y en el historial de esta ERS; si afecta alcance o plazo, se acuerda con Discol.
- **Validación:** demostraciones al final de cada versión con auxiliares y coordinador.

## 11. Prácticas de ingeniería

**Repositorio y versionamiento**

- Git con flujo GitHub Flow: `main` siempre desplegable y protegida; trabajo en ramas cortas `feat/rf-18-envio-respuesta`, `fix/...`, `chore/...`.
- Pull request obligatorio con revisión (o autorrevisión con lista de verificación si se trabaja solo) y CI en verde antes de fusionar.
- Commits con Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`).
- Versionado semántico (MAJOR.MINOR.PATCH), etiquetas por versión y CHANGELOG generado.
- Issues y proyecto de GitHub con plantillas, vinculados a los RF.

**Estructura sugerida del repositorio**

- `apps/api` (Express + TypeScript), `apps/web` (React), `packages/shared` (tipos comunes)
- `docs/` (esta ERS, decisiones de arquitectura en `docs/adr/`, manual de operación)
- `docker-compose.yml`, `.env.example`, `.github/workflows/`

**Calidad**

- Lint y formato (ESLint, Prettier) con hooks previos al commit.
- Pruebas: unitarias (cálculo de términos, extractor de campos), de integración (API y base de datos de pruebas) y de extremo a extremo para el flujo principal.
- Integración continua: lint, tipos, pruebas y compilación en cada pull request.
- Migraciones de base de datos versionadas en el repositorio.
- Escaneo de secretos y de dependencias.

**Arquitectura**

- Monolito modular: ingesta, términos, casos, correo, trazabilidad e informes como módulos con límites claros.
- Tareas programadas dentro del backend (node-cron) con bloqueo para que no se ejecuten dos veces.
- Decisiones importantes registradas como ADR cortos.

**Operación**

- Tres entornos: desarrollo, pruebas, producción; configuración por variables de entorno.
- Respaldos automáticos, monitoreo de la ingesta y del envío, y un manual de recuperación.

## 12. Plan por versiones

| Versión                | Contenido                                                                      | Requisitos principales               |
| ---------------------- | ------------------------------------------------------------------------------ | ------------------------------------ |
| V0 Fundaciones         | Repositorio, CI, base de datos, autenticación y roles                          | RF-30, RF-31, RNF-01, RNF-02, RNF-11 |
| V1 Núcleo              | Ingesta, radicación, términos y bandeja                                        | RF-01 a RF-15                        |
| V2 Respuesta y control | Respuesta desde la plataforma, plantillas, alertas y trazabilidad completa     | RF-16 a RF-26, RNF-12                |
| V3 Informes            | Tablero e informe mensual                                                      | RF-27 a RF-29                        |
| V4 Cierre              | Migración del histórico, pruebas de carga, capacitación y puesta en producción | RF-32, RNF-05, RNF-06                |

## 13. Riesgos

| Riesgo                                                   | Mitigación                                                                              |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Las respuestas enviadas desde la plataforma caen en spam | SPF, DKIM y DMARC; remitente del dominio; pruebas de entregabilidad antes de producción |
| Límites de envío del proveedor                           | Confirmar cuotas de DreamHost; cola de envío con reintentos                             |
| Formato de correo cambia o difiere (Surtigas)            | Extractor con reglas configurables y bandeja "por clasificar"                           |
| Plazos mal interpretados                                 | Validación con jurídico y con el contrato de cada cliente antes de V1                   |
| Dependencia de una sola persona para el desarrollo       | Documentación en el repositorio, ADR y pruebas automáticas                              |
| Resistencia al cambio de hoja de cálculo a plataforma    | Capacitación, migración del histórico y acompañamiento en las primeras semanas          |

## 14. Pendientes por definir

1. Los 2 días antes de la multa: ¿son hábiles o calendario?
2. Plazo base por tipo de PQR y por cliente (contrato y normativa aplicable).
3. Si las respuestas requieren aprobación del coordinador antes de salir.
4. Si la respuesta debe ir con copia a los destinatarios originales (Acuacar, Veolia).
5. Cuántos buzones se leerán y cuáles; límites de envío y configuración DNS en DreamHost.
6. Formato del correo de Surtigas.
7. Política de retención de datos y quién puede ver datos personales.
8. Dónde se alojará el sistema (VPS, proveedor) y quién lo opera.
9. Formato de informe: sin exigencia por ahora; se propone una plantilla base y se ajusta con la primera entrega.
