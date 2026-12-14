# ADR-004 — Autenticación con JWT corto y refresh rotativo

- **Estado:** aceptado
- **Fecha:** 2026-12-14

## Contexto

La plataforma maneja datos personales y acciones irreversibles (envío de respuestas, cierre de casos). La ERS exige autenticación, roles y sesión segura, pero no fija un mecanismo.

## Decisión

- **Access token** JWT HS256, vida de 15 minutos, firmado con `JWT_SECRET`, con `sub`, `role`, `email`, `ver` (versión de token del usuario), `iss`, `aud`, `jti`. Se mantiene en memoria del cliente; nunca en `localStorage`.
- **Refresh token** opaco de 256 bits, entregado en cookie `httpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`, `Secure` en producción. En la base solo se guarda su hash SHA-256.
- **Rotación en cada refresco.** Un token ya rotado se rechaza; el registro conserva `replaced_by_token_hash` para auditoría.
- **Invalidación global por usuario** mediante `token_version`: cambiar rol o desactivar una cuenta invalida todos sus access tokens emitidos.
- **Contraseñas** con Argon2id (`memoryCost` 19456, `timeCost` 2, paralelismo 1).
- **Límite de intentos** en login (10 cada 15 minutos por IP) y límite global en la API.
- **CSRF:** cookie `SameSite=Lax`, CORS con lista explícita de orígenes y verificación de `Origin` en refresco y cierre de sesión.

## Consecuencias

- El cliente debe restaurar la sesión al cargar mediante `POST /auth/refresh` y luego `GET /auth/me`.
- Un refresh token robado y reutilizado no invalida automáticamente toda la familia de tokens; la detección de reutilización se limita a rechazar el token rotado. Endurecerlo (revocación de familia) queda como mejora.
- No hay recuperación de contraseña ni MFA en V0; son requisitos pendientes de decisión y diseño.
- El secreto debe tener al menos 32 caracteres y rotarse con un procedimiento que invalide sesiones.
