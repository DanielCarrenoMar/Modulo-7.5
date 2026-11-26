# Fase 1 — MVP Funcional, Proxy CORS y Calidad de Código

## Objetivo

Construir la primera versión navegable de **Módulo 7** (PWA móvil en modo claro/oscuro) conectada a `modulo7.ucab.edu.ve` a través del Proxy CORS controlado en Cloudflare Workers, con gestión de PAT, cursos favoritos sincronizados, módulos, contenidos embebidos/redirigidos y calendario de fechas límite con exportación `.ics`.

## Requisitos Funcionales

1. **Proxy CORS controlado (`apps/worker`):**
   - `GET /health` responde `{ ok: true, service: "modulo7-worker" }`.
   - `GET /canvas/api/v1/*` reenvía a `https://modulo7.ucab.edu.ve/api/v1/*` preservando query params, `Authorization: Bearer <token>` y cabeceras `Link` de paginación.
   - `POST` y `DELETE /canvas/api/v1/users/self/favorites/courses/:courseId` permitidos únicamente con `courseId` numérico.
   - Cualquier otro método de escritura (`POST`/`PUT`/`PATCH`/`DELETE`) responde `405`.
   - `GET /canvas/download?url=...` valida host contra allowlist de Canvas/Instructure/S3 y bloquea hosts ajenos con `403`.
   - Cabeceras CORS estrictas basadas en `ALLOWED_ORIGINS` (preflight `OPTIONS` soportado).
2. **Lógica compartida (`packages/shared`):**
   - Conversión a escala base 20 (`toBase20`, `convertScoreStatisticsToBase20`) con manejo seguro de `null`, `0` y negativos.
   - Parser de cabecera `Link` de Canvas para paginación completa.
   - Generador de archivos `.ics` estándar (RFC 5545) y URLs de "Agregar a Google Calendar" a partir de entregas con fecha límite.
   - Sanitizador/clasificador de ítems de módulo (in-app vs. redirección externa a `modulo7.ucab.edu.ve`).
3. **Configuración de PAT y Onboarding (`apps/web`):**
   - Sin token por defecto en producción.
   - Pantalla de configuración inicial con guía clara para generar el PAT en `modulo7.ucab.edu.ve/profile/settings`, validación del token contra `/users/self/profile`, almacenamiento local y opción para cerrar sesión / borrar token.
4. **Dashboard de Materias y Favoritos:**
   - Muestra por defecto las materias marcadas como **favoritas** en Canvas.
   - Vista _"Todas las materias"_ para activar/desactivar favoritos sincronizados con Canvas (`POST`/`DELETE` con feedback inmediato y rollback ante error).
5. **Vista de Curso y Módulos:**
   - Lista módulos y sus ítems ordenados.
   - Renderiza in-app: **Páginas HTML** (sanitizadas), **Programa/Syllabus** y **Anuncios**.
   - Redirige a `modulo7.ucab.edu.ve` con tarjeta clara: **Exámenes supervisados / Quizzes**, **Entregas de tareas** y **Foros**.
6. **Calendario de Fechas Límite y Exportación `.ics`:**
   - Vista enfocada únicamente en fechas límite (_due dates_) de tareas publicadas de cursos favoritos.
   - Botón para descargar `.ics` (todas las próximas entregas o una entrega puntual) y enlace directo a Google Calendar.
7. **Navegación Móvil, Logo y Tema:**
   - Barra de navegación inferior mobile-first (_Inicio/Materias_, _Calendario_, _Novedades_, _Ajustes_).
   - Logo exclusivo de **Módulo 7** y selector de tema **Claro / Oscuro / Sistema** persistente.

## Criterio de Aceptación (TDD)

- Todos los tests aprobados de Fase 1 en `packages/shared`, `apps/worker` y `apps/web` pasan en verde.
- `pnpm verify` termina con código de salida `0`.
