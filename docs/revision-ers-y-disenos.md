# Revisión de proyecto — Plataforma PQR Discol

**Fecha:** 14 de diciembre de 2026
**Alcance revisado:** ERS v0.1, tres diseños visuales (bandeja, detalle y tablero) y estado del repositorio local.
**Veredicto:** la ERS es una base sólida para construir. El repositorio aún no tiene código ni commits. Se puede iniciar V0 (fundaciones), pero V1 (ingesta, términos y bandeja) no debería comenzar sin cerrar los bloqueantes de la sección 4.

## 1. Resumen ejecutivo

- **Requisitos:** buena estructura. Hay 32 requisitos funcionales, 12 no funcionales, 9 reglas de negocio, criterios de aceptación y matriz de trazabilidad. El alcance y la priorización MoSCoW son claros.
- **Diseño:** las tres pantallas cubren el flujo principal (bandeja → detalle → tablero), pero faltan alrededor de doce flujos de interfaz necesarios para cumplir los requisitos.
- **Código:** no existe todavía. `main` no tiene commits y `docs/` está sin seguimiento.
- **Entorno:** Node 26.15, npm 11.21 y Git 2.56 están disponibles; Docker no está instalado y la ERS lo exige.
- **Riesgo principal:** la definición de plazos, alertas y cierre. De ella dependen la bandeja, el tablero, los informes y la operación diaria. Si se implementa con ambigüedad, el sistema puede marcar casos como vencidos antes de tiempo o cerrar casos de forma inconsistente.

| Área             | Estado   | Comentario                                            |
| ---------------- | -------- | ----------------------------------------------------- |
| Requisitos       | Amarillo | Sólidos, con decisiones de negocio pendientes         |
| Diseño visual    | Amarillo | Buen flujo principal; faltan pantallas y estados      |
| Código           | Rojo     | Aún no existe                                         |
| Repositorio y CI | Amarillo | Git inicializado, sin primer commit ni automatización |
| Entorno local    | Amarillo | Falta Docker para reproducir la plataforma            |

## 2. Estado del repositorio

La revisión se hizo sobre un repositorio sin commits. Ese era el estado inicial:

| Elemento                             | Estado inicial                                                           |
| ------------------------------------ | ------------------------------------------------------------------------ |
| Rama                                 | `main`, sin commits                                                      |
| Archivos versionados                 | Ninguno                                                                  |
| `docs/`                              | Dos archivos sin seguimiento: ERS y zip de diseños                       |
| Estructura propuesta en la ERS       | No existía (`apps/api`, `apps/web`, `packages/shared`, `docs/adr`, etc.) |
| README, `.gitignore`, `.env.example` | No existían                                                              |
| CI/CD                                | No existía                                                               |
| ADR                                  | No existían                                                              |
| Docker                               | No instalado en el equipo                                                |
| Diseños                              | Tres PNG de 2560 × 1440 px                                               |

**Avance V0 (misma fecha):** se creó la base del monorepo con `shared/`, `server/` y `client/`; API con autenticación, RBAC, usuarios y health checks; SPA con login y gestión de usuarios; 22 tablas y migración inicial; Docker Compose, Dockerfiles, CI y Dependabot; ocho ADR y documentación de arquitectura. Docker sigue sin instalarse en el equipo, por lo que la migración se validará en CI y en un equipo con Docker; los cambios aún no tienen commit. El detalle está en [`README.md`](../README.md).

La ERS propone GitHub Flow, Conventional Commits, versionado semántico, CI, migraciones y ADR. La base ya materializa CI, migraciones y ADR; quedan pendientes el primer commit, la protección de rama y la convención de commits en la práctica.

## 3. Fortalezas de la ERS

- Los requisitos tienen identificador, prioridad y criterios de aceptación asociados.
- La separación por módulos (ingesta, términos, casos, correo, trazabilidad, informes) es adecuada para un monolito modular.
- Las reglas de negocio críticas están explícitas: fecha del encabezado `Date`, días hábiles, festivos, responsable único, inmutabilidad de eventos y no duplicar por `Message-ID`.
- Los requisitos no funcionales cubren seguridad, privacidad, rendimiento, respaldo, auditabilidad, accesibilidad, observabilidad y portabilidad.
- El plan por versiones permite entregar valor sin construir todo el producto de una vez.
- Los riesgos identificados son realistas, especialmente entregabilidad del correo y dependencia de una sola persona.

## 4. Hallazgos bloqueantes

Estos puntos impiden implementar y aceptar V1 con seguridad. No son errores de redacción: son decisiones que deben quedar cerradas antes de codificar.

### REV-01 — Plazos, festivos y fecha de inicio

**Evidencia:** RF-09, RF-10 y RF-12; RN-01, RN-02, RN-03 y RN-05; pendientes 1 y 2 de la sección 14.

Falta:

- La tabla de plazos por cliente y tipo de PQR. Hoy no hay valores concretos ni vigencia por contrato.
- La regla para correos recibidos en sábado, domingo o festivo.
- La regla cuando la fecha límite calculada cae en festivo.
- La definición de si los 2 días de la meta interna son hábiles o calendario.
- El manejo de zona horaria y del año en el cálculo.
- La fuente y actualización del calendario de festivos de Colombia.

**Impacto:** es el corazón del producto. Sin esta definición no se pueden calcular alertas, ordenar la bandeja, medir cumplimiento ni generar informes.

**Recomendación:** crear un ADR con el algoritmo y un modelo de datos versionado:

- `sla_rule(client_id, pqr_type_id, business_days, valid_from, valid_to)`.
- `holiday(date, name, year)`.
- Campos calculados y persistidos: `received_at`, `date_header`, `deadline_at`, `internal_goal_at`, `business_days_total`.
- Zona horaria `America/Bogota`; almacenamiento en UTC.
- Regla explícita para festivos y fines de semana.
- Pruebas unitarias con año nuevo, festivo intermedio, recepción en festivo y fecha límite en festivo.

### REV-02 — Alertas al 70 % y al 100 %, y significado de "vencido"

**Evidencia:** RF-11 y RN-02.

La ERS dice que las alertas se calculan sobre la meta interna, pero no define:

- El 70 % de qué: ¿días hábiles transcurridos?, ¿tiempo calendario?, ¿porcentaje de la meta interna?
- La regla de redondeo (por ejemplo, 70 % de 9 días hábiles).
- Quién recibe la alerta y por qué canal.
- Si "marca el caso como vencido" se refiere a la meta interna o a la fecha límite legal.
- Cuántas veces se envía una misma alerta y cómo se evita el spam.

**Impacto:** un caso puede aparecer como vencido dos días antes de la fecha legal, o recibir alertas duplicadas. El tablero y los informes heredarían el error.

**Recomendación:** separar tres conceptos:

- **En riesgo:** se alcanzó el 70 % del plazo de la meta interna.
- **Meta interna vencida:** pasó la meta interna, pero aún no la fecha legal.
- **Vencido:** pasó la fecha límite legal.

Definir el porcentaje sobre días hábiles transcurridos, con redondeo documentado, una sola alerta por umbral y por caso, destinatarios por rol y canal (preferiblemente notificación interna; el correo puede generar bucles con el buzón `pqr`).

### REV-03 — Máquina de estados y cierre del caso

**Evidencia:** RF-14, RF-22, RN-07 y el criterio de aceptación de RF-18.

Hay una contradicción directa:

- RF-18 dice que al enviar la respuesta el caso pasa a **Respondida**.
- RF-22 dice que el caso **se cierra** al enviar la respuesta.
- RF-14 incluye **Respondida** y **Cerrada** como estados distintos.
- RF-23 (aprobación opcional) no tiene un estado o subestado asociado.

Tampoco está definido:

- Quién puede hacer cada transición.
- Si el cierre es automático o requiere confirmación.
- Qué pasa con el término legal al reabrir un caso.
- Si "por clasificar" es un estado o una bandeja independiente.

**Impacto:** la API, la bandeja y los informes no pueden implementarse de forma consistente. Un mismo envío podría dejar el caso en dos estados diferentes.

**Recomendación:** documentar una tabla de transiciones con estado origen, estado destino, rol que la ejecuta, campos obligatorios y evento generado. Definir explícitamente el ciclo:

`Radicada → Asignada → En gestión → Respondida → Cerrada`

y las transiciones de reapertura. Decidir si el envío deja el caso en Respondida y un proceso posterior lo cierra, o si se cierra inmediatamente; en cualquier caso, RF-22 debe reflejar la misma decisión. Si se activa RF-23, modelar "Pendiente de aprobación" como estado o bandera, no dejarlo implícito.

### REV-04 — Radicado cuando no se identifica cliente o tipo

**Evidencia:** RF-07 y RF-08.

RF-07 manda a una bandeja "por clasificar" los casos sin cliente o tipo. Pero RF-08 genera el radicado único **por cliente**, con un formato que incluye el prefijo del cliente (por ejemplo `ACU-2026-000123`). Si no hay cliente, no hay prefijo ni secuencia clara.

Tampoco está definido:

- Si el caso recibe un radicado provisional.
- Qué pasa con ese radicado cuando se clasifica.
- Cómo se garantiza la secuencia sin duplicados si dos correos se procesan al mismo tiempo.
- Si la secuencia se reinicia por año y por cliente.

**Impacto:** no se puede radicar un caso no clasificado; es un escenario frecuente en la ingesta real.

**Recomendación:** definir un radicado provisional (por ejemplo `TMP-2026-000045`) o permitir el caso sin radicado hasta la clasificación. Al clasificar, asignar el radicado definitivo, conservar el provisional como alias y registrar el cambio como evento. La secuencia debe vivir en base de datos, con restricción única por cliente y año, generada dentro de una transacción. Probar creación concurrente.

### REV-05 — Ingesta de correo: casos límite e idempotencia

**Evidencia:** RF-01, RF-02, RF-03, RF-05 y RF-06.

La ERS cubre el caso feliz, pero no define:

- Correos automáticos: respuestas fuera de oficina, rebotes, notificaciones de no entrega.
- Correos sin `Message-ID` o con `Message-ID` repetido en varios buzones.
- Correos que responden a un hilo ya cerrado.
- Correos con varias PQR en un mismo mensaje.
- Correos HTML sin versión texto, con comillas, firmas o imágenes en línea.
- Adjuntos: tamaño máximo, tipos permitidos, antivirus, almacenamiento y retención.
- Correos enviados por los propios auxiliares desde su cliente de correo.
- Alcance exacto de los buzones que se leerán y qué se hace con los que no son PQR.

**Impacto:** duplicados, casos perdidos, hilos mal asociados o bucles de correo. Es el módulo con más casos borde y el más difícil de corregir después.

**Recomendación:** definir un pipeline de ingesta con `.eml` original, cabeceras, parseo MIME, reglas de ignorado, resolución de hilo y cola de errores. Usar como clave `Message-ID + buzón`, con respaldo por hash de cabeceras si falta el identificador. Crear un corpus de correos anonimizados de Acuacar y Surtigas para pruebas de integración. Definir explícitamente la política para respuestas enviadas fuera de la plataforma.

### REV-06 — Envío: identidad, cabeceras y entregabilidad

**Evidencia:** RF-18, RF-20, RF-21 y RNF-12; pendiente 4 de la sección 14.

No está definido:

- La dirección `From` (¿buzón compartido?, ¿por cliente?, ¿por auxiliar?).
- `Reply-To` y si se responde a todos los destinatarios originales o solo al remitente.
- Manejo de CC y CCO.
- Firma, formato HTML/texto y adjuntos de la respuesta.
- Asociación de `In-Reply-To` y `References` para conservar el hilo.
- Quién administra SPF, DKIM y DMARC y con qué dominio.
- Límites de envío y comportamiento ante rebotes.
- Si la respuesta se puede editar después de enviada.
- Cómo se prueba la entregabilidad antes de producción.

**Impacto:** una respuesta puede salir a la persona equivocada, romper el hilo, llegar a spam o no quedar registrada correctamente. Es una acción irreversible hacia el cliente.

**Recomendación:** ADR de correo saliente con política de cabeceras, identidad por cliente, remitente autorizado, firma, adjuntos y reintentos. Guardar el mensaje renderizado y la respuesta del proveedor. Probar con Mailpit en desarrollo y con el dominio real antes de producción. Documentar el DNS en el manual de operación.

### REV-07 — Autorización y seguridad de las acciones

**Evidencia:** RF-30, RNF-01, RNF-03 y RNF-07.

La ERS define cuatro roles, pero no una matriz de permisos. Acciones como enviar una respuesta, reasignar, cerrar, reabrir, exportar datos personales o configurar plazos no tienen rol asignado. Tampoco hay diseño de login, recuperación de contraseña, sesión, bloqueo por intentos fallidos ni auditoría de consultas a datos sensibles.

**Impacto:** no se pueden implementar endpoints seguros por rol; el rol Auditor podría terminar con permisos de escritura o el Auxiliar con acceso a configuración.

**Recomendación:** matriz rol × acción, denegación por defecto y pruebas por rol. Definir autenticación (argon2/bcrypt, token de acceso corto y refresh), recuperación de contraseña, rate limiting y registro de accesos a datos personales. El rol Auditor debe ser de solo lectura también en el servidor, no solo en la interfaz.

## 5. Hallazgos importantes

### IMP-01 — Notificaciones sin canal ni destinatarios

RF-11 exige alertas, pero no define canal, destinatarios, horario, agrupación ni escalamiento. Además, enviar alertas al buzón `pqr` puede realimentar la ingesta. Definir notificaciones internas (bandeja del sistema), correo a responsables y configuración por rol.

### IMP-02 — Privacidad y retención

RNF-03 exige aviso de privacidad, acceso por rol, registro de consultas y política de retención; no hay requisito funcional que lo implemente. Hay que decidir qué campos son sensibles (documento, teléfono, dirección), cómo se enmascaran en listados, quién puede verlos, cuánto se conservan y cómo se atiende una solicitud de supresión sin romper la inmutabilidad de los eventos. La respuesta probable es anonimización, no borrado.

### IMP-03 — Inmutabilidad real de la auditoría

RF-24 y RNF-07 prohíben editar o borrar eventos desde la aplicación. Eso no impide que un administrador de base de datos los altere. Definir permisos de base de datos de solo inserción, ausencia de endpoints de modificación, respaldos y, si se requiere evidencia legal, la cadena de hash de RF-26. La tabla de eventos también debe cubrir lecturas de datos sensibles, no solo cambios.

### IMP-04 — Informes y métricas sin fórmula

RF-28 exige informe mensual en PDF y Excel, pero no hay diseño, plantilla ni definición de fórmulas. Falta decidir:

- Si el cumplimiento se mide contra la meta interna o contra la fecha legal.
- Qué periodo se usa (fecha de recepción o de respuesta).
- Cómo se tratan casos reabiertos, anulados o migrados.
- Cómo se calcula el tiempo medio en días hábiles.
- Qué columnas y filtros tendrá el informe.

Sin esto, el tablero y el informe pueden dar cifras distintas para el mismo mes.

### IMP-05 — Migración del histórico

RF-32 no tiene muestra de la hoja de cálculo, mapeo de columnas, reglas de deduplicación ni plan de corte. Definir cómo se asignan radicados históricos, cómo se calculan plazos ya vencidos, cómo se marcan como migrados y cómo se evita que disparen alertas. Se necesita una muestra anonimizada y un ensayo de conciliación.

### IMP-06 — Rendimiento y operación sin umbrales medibles

RNF-05 habla de 10.000 casos y 2 segundos, pero no define concurrencia, tamaño de adjuntos ni si son casos totales o abiertos. RNF-06 no fija RPO/RTO. RNF-10 no define métricas ni umbrales de alerta. Antes de V1 conviene acordar:

- Paginación y filtros en servidor.
- Índices para bandeja y vencimientos.
- Prueba de carga con datos sembrados.
- Respaldo diario, restauración probada y retención.
- Health checks, logs estructurados y alertas de ingesta/envío.

### IMP-07 — Cobertura de diseño insuficiente

Las tres pantallas cubren la bandeja, el detalle y el tablero. No hay diseño para login, administración, informes, casos por clasificar, notas internas, reapertura, aprobación, plantillas ni gestión de usuarios. La sección 6.3 detalla la cobertura.

### IMP-08 — Accesibilidad y estados de interfaz

El contraste de los colores propuestos cumple AA, y los estados usan icono además de color. Falta especificar foco visible, navegación por teclado, etiquetas de formulario, anuncios accesibles de errores, semántica de tablas, tamaño mínimo de texto y comportamiento a 1366 × 768 y con zoom al 200 %. También faltan estados de carga, vacío, error, sin permisos y confirmaciones.

### IMP-09 — Stack y base del repositorio sin decidir

La ERS deja abierto MariaDB/PostgreSQL. La decisión posterior del equipo fue **MariaDB 11.4 LTS**; PostgreSQL queda descartado. También se eligió npm workspaces para el monorepo, Drizzle ORM para migraciones, Vitest para pruebas y Docker Compose como entorno reproducible. Docker no está instalado en el equipo de desarrollo, así que la migración real se validará en CI y en un equipo con Docker.

### IMP-10 — Falta un corpus de pruebas y datos semilla

No hay correos de ejemplo ni muestra de la hoja de cálculo. Sin fixtures anonimizados no se puede probar el extractor de Acuacar ni preparar Surtigas. Conviene crear un set de al menos 15 correos por cliente, con casos de campos faltantes, HTML, adjuntos, respuestas y duplicados, más una semilla de demostración separada de los datos reales.

## 6. Revisión de los diseños visuales

### 6.1 Tokens extraídos

Los colores de los PNG son consistentes y se pueden convertir en tokens de Ant Design:

| Token             | Hex                   | Uso                       | Contraste            |
| ----------------- | --------------------- | ------------------------- | -------------------- |
| Fondo de página   | `#F6F7F9`             | Lienzo general            | —                    |
| Superficie        | `#FFFFFF`             | Tarjetas y tablas         | —                    |
| Borde             | `#E2E8F0`             | Separadores y bordes      | —                    |
| Cabecera de tabla | `#F1F5F9`             | Fila de títulos           | —                    |
| Texto principal   | `#0F172A`             | Títulos y celdas          | 17,85:1 sobre blanco |
| Texto secundario  | `#475569`             | Ayudas y metadatos        | 7,58:1 sobre blanco  |
| Primario          | `#0B5CAD`             | Enlaces y botón principal | 6,67:1 sobre blanco  |
| Éxito             | `#DCFCE7` / `#166534` | Fondo / texto             | 6,49:1               |
| Advertencia       | `#FEF3C7` / `#92400E` | Fondo / texto             | 6,37:1               |
| Peligro           | `#FEE2E2` / `#991B1B` | Fondo / texto             | 6,80:1               |

Todos los pares de texto cumplen AA. La tipografía se parece a Inter o a la fuente del sistema; conviene fijar una familia y una escala (por ejemplo, Inter con respaldo en la fuente del sistema). Definir también radios, sombras, espaciado en múltiplos de 4 u 8 y estados de foco.

### 6.2 Bandeja de casos

**Lo que funciona:** jerarquía clara, filtros visibles, tabla legible, plazo restante con icono y color, y una nota explícita de orden por urgencia. El enlace del radicado es el punto de entrada natural al detalle.

**Brechas:**

- Falta el filtro por tipo que exige RF-15.
- No hay columna de estado; con un filtro de estado activo el usuario no ve en qué estado está cada caso.
- No hay búsqueda por radicado.
- No hay paginación ni estado de carga; con 10.000 casos la tabla necesita paginación en servidor.
- "Abiertos" no está definido; debe mapearse a estados concretos.
- El plazo restante muestra días, pero no la fecha límite ni la meta interna; añadir tooltip o columna secundaria.
- Falta el estado vacío, el error de carga y el estado sin resultados.
- Las acciones disponibles deben depender del rol, no solo del estado.

### 6.3 Detalle del caso

**Lo que funciona:** las tres columnas separan datos, gestión y trazabilidad; el botón primario es claro; la línea de tiempo cuenta la historia del caso; el chip de vencido es visible.

**Brechas:**

- No muestra el estado actual, el responsable actual ni la meta interna.
- "Fecha límite" es un placeholder; debe mostrar la fecha calculada y distinguirla de la meta interna.
- No hay hilo de correo ni adjuntos, aunque RF-02 y RF-06 los requieren.
- No hay notas internas (RF-16).
- No hay reapertura con motivo (RF-17).
- "Reasignar" no tiene modal ni campo de motivo (RF-13).
- No hay selector de plantilla ni variables (RF-19).
- No hay CC/CCO, adjuntos, vista previa ni firma en la respuesta.
- No hay borrador ni autoguardado; un error de navegación perdería el texto.
- No hay confirmación antes de enviar, aunque el envío es irreversible.
- No hay flujo de aprobación (RF-23).
- La línea de tiempo es resumida; RF-24 exige valores antes y después y usuario. Añadir detalle expandible.
- El botón "Enviar respuesta" aparece aunque el rol no tenga permiso; debe ocultarse o deshabilitarse con explicación.
- Falta un aviso legal cuando el caso está vencido y se va a responder.

### 6.4 Tablero de cumplimiento

**Lo que funciona:** los cuatro indicadores responden a las preguntas de gerencia; las barras comparan clientes y carga; el formato decimal con coma es adecuado para español.

**Brechas:**

- No hay selector de periodo ni de cliente; el título dice "Diciembre 2026" pero no se puede cambiar.
- No está definida la fórmula de "cumplimiento", "riesgo", "vencido" ni "tiempo medio".
- "Carga por auxiliar (casos abiertos)" mezcla porcentajes que no suman 100 % (70 %, 45 %, 10 %). Si es capacidad, falta la capacidad por persona; si es distribución, debe sumar 100 %. "Sin asignar" no es un auxiliar.
- Faltan valores absolutos junto a los porcentajes y una leyenda de escala.
- Las barras necesitan etiquetas accesibles y no depender solo del color.
- No hay tendencia mensual, comparación contra el mes anterior ni exportación.
- No hay estado de carga, vacío o error.
- El tablero no enlaza a la bandeja filtrada por los casos que componen cada indicador; eso es lo que realmente usa el coordinador.

### 6.5 Cobertura de flujos de interfaz

| Flujo / requisito                                            | ¿Diseñado? | Observación                                  |
| ------------------------------------------------------------ | ---------- | -------------------------------------------- |
| Login, sesión y recuperación (RF-30)                         | No         | No hay pantalla de acceso                    |
| Bandeja por clasificar (RF-07)                               | No         | No hay flujo para clasificar un caso         |
| Asignación y reasignación con motivo (RF-13)                 | Parcial    | Solo existe el botón "Reasignar"             |
| Notas internas (RF-16)                                       | No         | No hay componente ni historial               |
| Reapertura con motivo (RF-17)                                | No         | No hay acción ni estado                      |
| Hilo de correo y adjuntos (RF-02, RF-06)                     | No         | El detalle no muestra mensajes               |
| Plantillas y variables (RF-19)                               | No         | No hay selector ni editor                    |
| Aprobación del coordinador (RF-23)                           | No         | No hay bandeja de aprobación                 |
| Alertas y notificaciones (RF-11)                             | Parcial    | Solo aparece un evento en la línea de tiempo |
| Administración de clientes, tipos, plazos y festivos (RF-12) | No         | No hay pantalla de parametrización           |
| Gestión de usuarios y roles (RF-31)                          | No         | No hay pantalla                              |
| Informe mensual PDF/Excel (RF-28, RF-29)                     | No         | "Informes" está en el menú, sin diseño       |
| Migración del histórico (RF-32)                              | No         | No hay flujo de carga y conciliación         |
| Detalle de eventos con antes/después (RF-24, RF-25)          | Parcial    | La línea de tiempo es resumida               |

### 6.6 Accesibilidad

- Los contrastes calculados cumplen AA.
- Los chips usan icono además de color; mantener esa práctica en tablas y gráficos.
- Añadir foco visible de 2 px, orden de tabulación lógico y activación por teclado de filtros y filas.
- Usar `th scope="col"`, etiquetas asociadas a los selects y texto alternativo en iconos.
- Anunciar errores y confirmaciones con `aria-live`.
- Probar a 1366 × 768 y con zoom al 200 %.
- Evitar texto auxiliar menor a 12 px.
- Los botones de solo icono deben tener nombre accesible.

### 6.7 Estados que faltan en el sistema de diseño

Carga, vacío, sin resultados, error con reintento, sin permisos, sesión expirada, confirmación de envío, confirmación de reasignación, confirmación de reapertura, éxito y error de envío, y cambios sin guardar. Sin estos estados, la interfaz se verá incompleta aunque las pantallas felices estén bien.

## 7. Decisiones de arquitectura

**Aclaración sobre el stack.** La ERS fija Express + TypeScript, React + TypeScript + Ant Design, MariaDB/PostgreSQL y Docker. El equipo eligió **MariaDB 11.4 LTS** y una estructura **`server/` + `client/` + `shared/` con npm workspaces**; PostgreSQL y la estructura literal `apps/*` quedan como alternativas descartadas, no como recomendaciones vigentes. Las decisiones tomadas se registran en `docs/adr/`.

| ADR                      | Estado    | Decisión                                                           |
| ------------------------ | --------- | ------------------------------------------------------------------ |
| ADR-001 Monolito modular | Aceptado  | Monorepo npm con `shared`, `server` y `client`; monolito modular   |
| ADR-002 Base de datos    | Aceptado  | MariaDB 11.4 LTS, `utf8mb4`, fechas UTC                            |
| ADR-003 Persistencia     | Aceptado  | Drizzle ORM + migraciones SQL versionadas                          |
| ADR-004 Autenticación    | Aceptado  | JWT corto + refresh opaco rotativo en cookie `httpOnly`            |
| ADR-005 RBAC             | Aceptado  | Permisos atómicos compartidos; matriz pendiente de validar         |
| ADR-006 Auditoría        | Aceptado  | Eventos de solo inserción + outbox; inmutabilidad física pendiente |
| ADR-007 Ingesta          | Propuesto | IMAP idempotente, `.eml` crudo, deduplicación y cuarentena         |
| ADR-008 Frontend         | Aceptado  | React 19 + Ant Design 6 con los tokens de los diseños              |

### Temas que siguen abiertos

| Tema                  | Qué falta decidir                                                        |
| --------------------- | ------------------------------------------------------------------------ |
| Términos y calendario | Plazos por cliente/tipo, festivos, fecha de inicio y redondeo            |
| Estados               | Cierre, aprobación y reapertura; permisos por transición                 |
| Correo saliente       | Identidad, `From`/`Reply-To`, CC/CCO, firma, adjuntos y límites          |
| Archivos              | Volumen local en desarrollo y almacenamiento S3-compatible en producción |
| Informes              | Fórmulas acordadas, PDF/Excel y conciliación contra cálculo manual       |
| Retención             | Plazo, anonimización y acceso a datos personales                         |

## 8. Plan de trabajo recomendado

| Etapa                  | Entregable                                                                                                                              | Puerta de salida                                                                 |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| S0 Fundaciones         | ADR 001–004, estructura del monorepo, Docker Compose, MariaDB 11.4, migraciones, login, roles, health check, CI, README, `.env.example` | CI en verde; login y RBAC probados; `docker compose up` reproducible             |
| V1 Núcleo              | Ingesta IMAP, extractor, radicación, términos, bandeja, por clasificar                                                                  | Pruebas con corpus; idempotencia; cálculo con festivos; bandeja con 10.000 casos |
| V2 Respuesta y control | Envío SMTP, hilo, plantillas, notas, reasignación, reapertura, alertas, auditoría                                                       | Envío probado en Mailpit; transiciones cubiertas; auditoría inmutable            |
| V3 Informes            | Tablero, informe mensual PDF/Excel, exportaciones                                                                                       | Conciliación contra un mes calculado a mano                                      |
| V4 Cierre              | Migración histórica, pruebas de carga, respaldos, manual, capacitación                                                                  | Restauración probada; carga aceptada; firma de Discol                            |

**Recomendación de secuencia:** no empezar por la bandeja. Primero cerrar el modelo de términos y la máquina de estados, porque la bandeja muestra el plazo y el detalle dispara el cierre. La interfaz puede construirse en paralelo con datos simulados, pero la lógica de negocio debe quedar definida antes.

## 9. Decisiones que deben cerrarse con Discol y jurídico

1. Plazos por cliente y tipo de PQR, con fundamento legal y vigencia. Responsable: Jurídico / Discol.
2. Si los 2 días de la meta interna son hábiles o calendario, y cómo se redondea el 70 %. Responsable: Jurídico / Coordinación.
3. Definición exacta de "en riesgo", "meta interna vencida" y "vencido"; destinatarios y canal de alertas. Responsable: Coordinación.
4. Política de cierre, aprobación y reapertura; si la reapertura reinicia el término. Responsable: Discol / Jurídico.
5. Identidad de envío, `From`, `Reply-To`, CC/CCO, firma, adjuntos y límites. Responsable: Discol / TI.
6. Buzones a leer, volumen, límites de DreamHost y tratamiento de respuestas enviadas fuera de la plataforma. Responsable: Discol / TI.
7. Fórmulas y formato del informe mensual. Responsable: Gerencia.
8. Retención, acceso a datos personales, aviso de privacidad y atención de derechos. Responsable: Jurídico.
9. Hospedaje, RPO/RTO, respaldos, monitoreo y quién opera. Responsable: Discol / TI.
10. Muestra anonimizada de la hoja de cálculo y de correos de Acuacar y Surtigas. Responsable: Discol.

## 10. Recomendación inmediata

1. Registrar la línea base del repositorio: primer commit con `docs/`, README, `.gitignore` y `.env.example`.
2. Escribir los ADR 001–004 y la matriz de permisos.
3. Crear el esqueleto V0 con la base de datos elegida, autenticación, RBAC, migraciones, Docker Compose y CI.
4. Convertir los tokens visuales en el tema de Ant Design y construir la bandeja y el detalle con datos simulados.
5. Preparar el corpus de correos y la semilla de demostración antes de V1.

Con esto, el proyecto pasa de una ERS buena a una base ejecutable y verificable.
