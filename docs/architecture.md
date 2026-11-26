# Arquitectura — Módulo 7 (PWA)

## 1. Visión y Principios

**Módulo 7** es una Aplicación Web Progresiva (PWA) móvil, ligera y _local-first_ para estudiantes de la comunidad UCAB sobre `modulo7.ucab.edu.ve` (Canvas LMS).

Principios rectores:

- **Identidad enfocada:** La marca, nombre y logotipo hacen referencia exclusivamente a **Módulo 7**. Sin configuraciones multi-institución.
- **Modo claro y modo oscuro:** Soportados nativamente desde Fase 1 con Tailwind CSS v4 puro (sin librería de componentes externa) y preferencia persistente (`system` | `light` | `dark`).
- **Privacidad por diseño:** El _Personal Access Token_ (PAT) es siempre configurable por el estudiante y **nunca existe un token por defecto en producción**. Si el usuario no activa notificaciones Push ni feed `.ics` suscribible, su PAT jamás abandona su dispositivo (salvo en tránsito hacia el proxy CORS para reenviar a Canvas).
- **Solo lectura + Favoritos sincronizados:** Exámenes supervisados, entregas de tareas (_submissions_) y foros redirigen a `modulo7.ucab.edu.ve`. La única operación de escritura permitida contra Canvas es marcar/desmarcar cursos favoritos (`/api/v1/users/self/favorites/courses/:id`).
- **Degradación elegante:** Si `/api/v1/courses/:id/files` responde `403 Forbidden`, la sección _"Otros archivos del curso"_ muestra un estado informativo discreto sin romper la vista del curso.

---

## 2. Estructura del Monorepo (`pnpm` workspaces)

```text
Modulo7.5/
├── apps/
│   ├── web/              # PWA React 19 + React Compiler + Vite + Tailwind v4 + React Router v7 + TanStack Query v5
│   └── worker/           # Cloudflare Worker (Proxy CORS controlado, Cron/Push/D1 en Fase 3, proxy IA stateless en Fase 4)
├── packages/
│   └── shared/           # Tipos Canvas, conversión base 20, paginación Link, diff de tareas, generador .ics, fixtures
└── docs/
    ├── architecture.md   # Este documento
    └── phases/           # Especificaciones y criterios de aceptación de Fases 1–4
```

Infraestructura 100% **Cloudflare**:

- Frontend: **Cloudflare Pages** (`apps/web/dist`)
- Edge API / Proxy / Cron: **Cloudflare Workers** (`apps/worker`)
- Base de datos Push & Feed (Fase 3): **Cloudflare D1**

---

## 3. Contratos de Red y Seguridad del Worker Proxy

### 3.1 Rutas del Worker (`apps/worker`)

| Ruta                                              | Método(s)                 | Propósito                                                                                                                                                                            |
| ------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/health`                                         | `GET`                     | Healthcheck del Worker (`{ ok: true, service: "modulo7-worker" }`)                                                                                                                   |
| `/canvas/api/v1/*`                                | `GET`                     | Proxy CORS estricto hacia `https://modulo7.ucab.edu.ve/api/v1/*`                                                                                                                     |
| `/canvas/api/v1/users/self/favorites/courses/:id` | `POST`, `DELETE`          | Marcar o quitar curso de favoritos en Canvas (única escritura permitida)                                                                                                             |
| `/canvas/download`                                | `GET`                     | Proxy controlado de descargas de archivos (PDFs, guías) siguiendo redirecciones únicamente hacia dominios permitidos de Canvas/Instructure/S3                                        |
| `/push/*`                                         | `POST`, `DELETE`, `PATCH` | (Fase 3) Gestión de suscripciones Web Push (VAPID), preferencias de recordatorios opt-in y token cifrado con AES-256-GCM                                                             |
| `/calendar/:feedToken.ics`                        | `GET`                     | (Fase 3) Feed suscribible `webcal://` generado desde D1/Canvas                                                                                                                       |
| `/ai/proxy`                                       | `POST`                    | (Fase 4) Pass-through _stateless_ opcional para proveedores BYOK sin CORS en navegador (Anthropic/Claude, endpoints OpenAI-compatible); cero persistencia y cero logging de API keys |

### 3.2 Invariantes de Seguridad del Proxy

1. **CORS estricto:** Solo responder `Access-Control-Allow-Origin` para orígenes permitidos en `ALLOWED_ORIGINS` (dominio de producción en Cloudflare Pages + `http://localhost:*` en desarrollo). Nunca `*` cuando se aceptan credenciales/Authorization.
2. **Allowlist de destinos (anti-SSRF):**
   - API REST: exclusivamente `https://modulo7.ucab.edu.ve/api/v1/...`.
   - Descargas (`/canvas/download?url=...`): validar esquema `https:` y hostname en allowlist estricta (`modulo7.ucab.edu.ve`, `*.instructure.com`, `*.canvas-user-content.com`, `instructure-uploads*.s3*.amazonaws.com`). Rechazar IPs privadas, `localhost`, o cualquier otro host con `403`.
3. **Allowlist de métodos:** Rechazar con `405 Method Not Allowed` cualquier `POST`/`PUT`/`PATCH`/`DELETE` fuera de `/canvas/api/v1/users/self/favorites/courses/:courseId` (con `courseId` numérico).
4. **Cero logging de secretos:** Jamás registrar cabeceras `Authorization`, `x-api-key` ni cuerpos con tokens.
5. **Reenvío de paginación:** Exponer la cabecera `Link` en `Access-Control-Expose-Headers` y reescribir/parsear enlaces de paginación para que el cliente pueda recorrer todas las páginas sin perder registros.

---

## 4. Contratos de Dominio (`packages/shared`)

### 4.1 Conversión a Escala Venezolana (Base 20)

```ts
notaBase20 = (score / pointsPossible) * 20;
```

Casos borde obligatorios:

- Si `pointsPossible <= 0`, `pointsPossible == null`, o `score == null` → retornar `null` (mostrar estado textual como _"Sin calificación"_ o _"Completo/Incompleto"_ en UI, nunca `NaN` ni `Infinity`).
- Aplicar la misma conversión a `score_statistics`: `mean`, `min`, `max`, `lower_q`, `median`, `upper_q`.
- Redondeo de presentación: 2 decimales (ej. `17.50 / 20`), preservando valor numérico preciso en lógica.

### 4.2 Materias Activas y Favoritos

- Fuente principal del dashboard: cursos favoritos (`GET /api/v1/users/self/favorites/courses`) para ocultar materias de semestres pasados.
- Vista _"Todas las materias"_ (`GET /api/v1/courses?enrollment_state=active&include[]=term&include[]=favorites`): permite al estudiante activar/desactivar la estrella de favorito (`POST`/`DELETE /api/v1/users/self/favorites/courses/:id`) con actualización optimista.

### 4.3 Contenidos del Curso (Lectura vs. Redirección)

- **Renderizado in-app (y caché offline en Fase 2):**
  - Estructura de Módulos y subtítulos
  - Páginas HTML de Canvas (_Pages_, sanitizadas contra XSS)
  - Programa / Syllabus (`syllabus_body`, sanitizado)
  - Anuncios del curso (_Announcements_)
  - Detalle de tareas (instrucciones, fecha límite, puntaje en base 20, historial de cambios)
  - Visor de PDFs (`PDF.js`) e imágenes; descarga/compartir nativo del SO para `.docx`, `.pptx`, `.xlsx`, `.zip`
  - _"Otros archivos del curso"_ (cruce `/files` menos archivos ya enlazados en `/modules`, con degradación elegante ante `403`)
- **Redirección externa a `modulo7.ucab.edu.ve`:**
  - Exámenes supervisados / Quizzes (tarjeta informativa + botón directo)
  - Entregas de tareas (_Submit assignment_)
  - Foros de discusión (_Discussions_)

### 4.4 Calificaciones y Feed de Novedades

- Sin calculadora de notas ni pestaña protagonista de calificaciones.
- Todas las notas publicadas (con `score_statistics` en base 20 cuando estén habilitadas) y cambios detectados en tareas convergen en un **Feed de Novedades / Notificaciones** general.

---

## 5. Modelo Local-First (Dexie / IndexedDB — Fase 2+)

Tablas previstas en `Modulo7DB`:

- `courses`: metadatos, `isFavorite`, `termName`, `syllabusHtml`, `filesAccessForbidden`, `lastSyncedAt`
- `modules` & `moduleItems`: estructura ordenada de módulos e ítems
- `files`: metadatos de archivos, `linkedInModule`, `cachedOffline`, `sizeBytes`, `mimeType`
- `fileBlobs`: almacenamiento binario (`Blob`) indexado por `fileId` para gestión de espacio por materia
- `assignments`: datos actuales + `updatedAt`
- `assignmentDiffs`: historial inmutable de cambios detectados (`due_at`, `points_possible`, `description`)
- `announcements` & `pages`: contenido HTML sanitizado para lectura offline
- `activityFeed`: novedades de calificaciones (en base 20 + `score_statistics`) y diffs de tareas
- `aiEvaluations`: evaluaciones extraídas y confirmadas por el usuario (título, fecha, porcentaje, curso)

---

## 6. Proveedores de IA (BYOK — Fase 4)

Arquitectura basada en adaptadores con interfaz común `AiProviderAdapter`:

- **Gemini** (`generativelanguage.googleapis.com`, directo CORS)
- **OpenRouter** (`openrouter.ai/api/v1`, directo CORS)
- **OpenAI** (`api.openai.com/v1`)
- **Anthropic / Claude** (`api.anthropic.com/v1`, vía `/ai/proxy` stateless por CORS)
- **OpenAI-Compatible / OpenCode / Custom** (`baseUrl` + `model` + `apiKey` configurables, directo o vía `/ai/proxy`)

Flujo en 4 pasos:

1. Descubrimiento económico de candidatos: heurística por nombre (_plan de evaluación, cronograma, sílabo, programa_) + texto de Syllabus/Páginas + PDFs ya descargados (con opción de escanear PDFs restantes bajo demanda).
2. Selección explícita por el estudiante de qué documentos analizar.
3. Extracción estructurada validada con esquema JSON estricto (`{ title, date, weightPercent, notes? }[]`).
4. Vista previa editable y exportación a Google Calendar, Apple Calendar o `.ics` (y adición al calendario interno).

---

## 7. Metodología TDD y Reglas para el Modelo Autónomo

Este repositorio sigue un ciclo estricto **Spec → Tests (RED) → Aprobación Humana → Implementación Autónoma (GREEN)**:

1. **Antes de implementar una fase**, se escriben sus tests de comportamiento y se revisan/aprueban junto con `docs/phases/phase-N.md`.
2. **Inmutabilidad de tests aprobados:** Durante la ejecución autónoma, el agente **NO debe borrar, debilitar ni saltar (`skip`)** tests aprobados para lograr que pasen. Solo puede agregar tests unitarios auxiliares si los necesita.
3. **Gate único de verificación:** Toda fase se considera completa únicamente cuando el comando raíz pasa sin errores ni advertencias:
   ```bash
   pnpm verify
   ```
   que ejecuta secuencialmente:
   1. `pnpm lint` (`oxlint`)
   2. `pnpm format:check` (`oxfmt --check`)
   3. `pnpm typecheck` (`tsc --noEmit` en todos los paquetes)
   4. `pnpm test` (`vitest run` en `packages/shared`, `apps/worker` y `apps/web`)
   5. `pnpm build` (compilación de producción de todos los paquetes)
4. **Cero dependencias de red externa en tests:** Todos los tests deben ser 100% deterministas usando fixtures locales de Canvas (`packages/shared/src/fixtures`) + MSW en `apps/web` + mocks de `fetch` en `apps/worker` + `fake-indexeddb`.
