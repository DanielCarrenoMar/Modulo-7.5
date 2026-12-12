# Arquitectura — Módulo 7 (PWA)

## 1. Visión y Principios

**Módulo 7** es una Aplicación Web Progresiva (PWA) móvil, ligera y _local-first_ para estudiantes de la comunidad UCAB sobre `modulo7.ucab.edu.ve` (Canvas LMS).

Principios rectores:

- **Identidad enfocada:** La marca, nombre y logotipo hacen referencia exclusivamente a **Módulo 7**. Sin configuraciones multi-institución.
- **Modo claro, modo oscuro y paletas locales:** Soportados nativamente desde Fase 1 con Tailwind CSS v4 puro (sin librería de componentes externa) y preferencia persistente (`system` | `light` | `dark`), extendidos en Fase 2 con una lista de paletas predefinidas y editor de paletas personalizadas almacenadas exclusivamente en el dispositivo (cero persistencia en servidor).
- **Privacidad por diseño:** El _Personal Access Token_ (PAT) es siempre configurable por el estudiante y **nunca existe un token por defecto en producción**. Si el usuario no activa notificaciones Push ni feed `.ics` suscribible, su PAT jamás abandona su dispositivo (salvo en tránsito hacia el proxy CORS para reenviar a Canvas).
- **Solo lectura + Favoritos sincronizados:** Exámenes supervisados, entregas de tareas (_submissions_) y foros redirigen a `modulo7.ucab.edu.ve`. La única operación de escritura permitida contra Canvas es marcar/desmarcar cursos favoritos (`/api/v1/users/self/favorites/courses/:id`).
- **Degradación elegante:** Si `/api/v1/courses/:id/files` responde `403 Forbidden`, la sección _"Otros archivos del curso"_ muestra un estado informativo discreto sin romper la vista del curso.
- **Estilo funcional sin clases (`no class`, `no new`):** No usar `class` ni el operador `new` en el código del proyecto (`apps/web`, `apps/worker` y `packages/shared`). Toda abstracción se construye mediante funciones puras, funciones fábrica (`create*`), _closures_, tipos/interfaces y objetos planos.
- **Variables internas en inglés:** Todas las variables, parámetros, funciones, tipos, propiedades internas y constantes del código que no se muestren al usuario final deben escribirse en inglés (los textos visibles en la interfaz, los fixtures que representan contenido UCAB y el nombre propio de la marca **Módulo 7** se mantienen en español).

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

### 2.1 Fronteras entre Paquetes

```text
packages/shared  <──  apps/web     (PWA / UI / TanStack Query / IndexedDB)
       ▲
       └──────────  apps/worker   (Edge Proxy / D1 / Cron / Push / AI Pass-through)
```

- `packages/shared`: lógica pura, determinista y agnóstica de runtime (conversión base 20, parser de `Link`, generador `.ics` + Google Calendar, clasificador de ítems de módulo, detector de diffs de tareas, validación anti-SSRF de hosts y contratos/fixtures de Canvas).
- `apps/web` nunca importa módulos de `apps/worker`; toda comunicación ocurre por HTTP contra las rutas del Worker.
- `apps/worker` es completamente _stateless_ en Fases 1–2; en Fase 3 persiste en D1 únicamente para usuarios _opt-in_ (Web Push / feed `.ics`).

### 2.2 Arquitectura Interna de `apps/web` (Feature-First + Local-First Ready)

Organización por verticales de dominio (`features/`) apoyadas sobre una composición global (`app/`), infraestructura transversal (`lib/`) y primitivos visuales puros (`ui/`):

```text
apps/web/src/
├── main.tsx                     # Bootstrap React + estilos
├── styles/
│   └── app.css                  # Tokens Tailwind v4 + variante .dark
│
├── app/                         # Composición global (sin lógica de negocio)
│   ├── App.tsx                  # Providers (QueryClient, Auth, Theme, Router)
│   ├── router.tsx               # Rutas React Router v7 + guard de PAT
│   ├── queryClient.ts           # Configuración TanStack Query (staleTime, cache)
│   └── layout/
│       ├── AppShell.tsx         # Layout mobile-first + cabecera + outlet
│       └── BottomNav.tsx        # Inicio/Materias, Calendario, Novedades, Ajustes
│
├── lib/                         # Infraestructura transversal del cliente
│   ├── canvas/
│   │   ├── client.ts            # Cliente HTTP funcional al Worker (/canvas/api/v1/* + paginación Link)
│   │   ├── queries.ts           # Query keys tipadas + queryOptions compartidas
│   │   └── errors.ts            # Errores tipados como objetos planos / uniones discriminadas
│   ├── storage/
│   │   ├── preferences.ts       # PAT, tema, paletas locales y límite de descarga automática offline (10 MB por defecto) [F2] en localStorage (lectura síncrona, sin efectos innecesarios)
│   │   └── db.ts                # [Fase 2] Adaptador funcional sobre IndexedDB / Modulo7DB
│   ├── html/
│   │   └── sanitize.ts          # Sanitización XSS para Pages, Syllabus y Announcements
│   ├── theme/
│   │   ├── ThemeProvider.tsx    # system | light | dark sincronizado con clase .dark y aplicación de paletas [F2]
│   │   └── palettes.ts          # [Fase 2] Paletas predefinidas y gestión/derivación de tokens para paletas personalizadas locales
│   └── pwa/                     # [Fase 2] Registro SW, estado offline y cuota de almacenamiento
│
├── repository/                  # Repositorios compartidos entre múltiples features (interfaz + adaptadores exportados como variables)
│   ├── canvasRepository.ts      # Cliente Canvas API
│   ├── driveRepository.ts       # Sincronización / respaldo con Google Drive
│   └── calendar/
│       ├── calendarRepository.ts        # Interfaz común CalendarRepository
│       ├── localCalendarRepository.ts   # Adaptador local sobre IndexedDB (lib/storage/db.ts)
│       └── remoteCalendarRepository.ts  # Adaptador remoto sobre Worker HTTP (token desde lib/auth/canvasSession.ts)
│
├── ui/                          # Primitivos visuales puros con Tailwind v4 (sin estado de negocio)
│   ├── Modulo7Logo.tsx
│   ├── Card.tsx
│   ├── EmptyState.tsx
│   ├── ExternalRedirectCard.tsx # Tarjeta unificada para Quizzes, Submissions y Discussions
│   └── SanitizedHtml.tsx        # Render seguro de HTML sanitizado
│
├── features/                    # Verticales de negocio (componentes + hooks + repository/ cuando es exclusivo de la feature)
│   ├── auth/                    # [Fase 1] Onboarding PAT, validación /users/self/profile, logout
│   ├── courses/                 # [Fase 1] Dashboard favoritos, "Todas las materias", detalle del curso, repository/notebookRepository.ts
│   ├── calendar/                # [Fase 1] Entregas próximas, exportación .ics y Google Calendar (+ webcal en F3)
│   ├── activity/                # [Fase 1–2] Feed unificado de notas base 20 + score_statistics + diffs + repository/{activityRepository,localActivityRepository,remoteActivityRepository}.ts
│   ├── settings/                # [Fase 1–4] Tema y paletas locales [F2], PAT/logout, caché y límite de descarga offline [F2], Push [F3] + repository/{pushPreferencesRepository,localPushPreferencesRepository,remotePushPreferencesRepository}.ts, IA BYOK [F4]
│   ├── files/                   # [Fase 2] Visor PDF.js, compartir nativo, caché de blobs por materia
│   ├── search/                  # [Fase 2] Índice offline con MiniSearch
│   └── ai-planner/              # [Fase 4] Adaptadores funcionales AiProviderAdapter + flujo en 4 pasos
│
└── test/                        # Harness determinista (setup.ts, msw.ts, helpers de render)
```

Reglas de diseño en `apps/web`:

- **Dependencias unidireccionales:** `app/` → `features/` → (`lib/` + `repository/` + `ui/` + `@modulo7/shared`). Una feature no importa internos de otra feature.
- **Repositorios local + remoto bajo interfaz común:** los datos persistidos tanto en local como en remoto se encapsulan detrás de una interfaz común con dos adaptadores exportados directamente como **variables** (objetos que implementan la interfaz, **no** funciones fábrica) y **sin parámetros** (`local*Repository` y `remote*Repository`), donde los adaptadores remotos obtienen el token directamente desde `lib/auth/canvasSession.ts` sin recibir dependencias ni credenciales por parámetro. Los repositorios compartidos viven en `repository/<dominio>/` (`repository/calendar/`) y los exclusivos de una feature viven en `features/<feature>/repository/` (`features/settings/repository/`, `features/activity/repository/`).
- **Puente limpio hacia Local-First (Fase 2):** los hooks de `features/` consumen `lib/canvas/queries.ts`. En Fase 2, el almacenamiento local en `lib/storage/db.ts` se integra detrás de esos mismos `queryFn` (_stale-while-revalidate_ + cálculo de `assignmentDiffs`) sin reescribir pantallas ni componentes.
- **Compatibilidad estricta con React Compiler (`oxlint`):** evitar `useEffect` para derivar estado o leer `localStorage` (`set-state-in-effect: error`); usar inicializadores puros en `useState(() => ...)` y `useSyncExternalStore` para estado externo (`localStorage`, `matchMedia`, `navigator.onLine`).
- **Notificaciones y errores transitorios con Toast Unificado:** toda notificación transitoria, confirmación de acción o mensaje de error no bloqueante (como errores de red, validaciones de acciones rápidas o avisos de configuración pendiente) debe usar **siempre** el sistema de toast unificado (`toast` de `lib/toast/toastStore.ts` o `useToast` de `lib/toast/useToast.ts`, renderizado globalmente por `ui/toast/ToastViewport.tsx`). No crear banners/toasts paralelos ni duplicar el mensaje en tarjetas o alertas inline fuera de formularios/modales donde la validación pertenezca a un campo específico.

### 2.3 Arquitectura Interna de `apps/worker` (Edge Clean con Inyección Funcional)

Worker liviano sin frameworks pesados, estructurado con funciones fábrica y dependencias inyectables para arranque mínimo en Cloudflare y tests 100% deterministas en Vitest:

```text
apps/worker/src/
├── index.ts                     # Entrypoint Cloudflare: export default { fetch, scheduled } + createWorkerHandler(deps)
├── env.ts                       # Tipos WorkerEnv (ALLOWED_ORIGINS, CANVAS_ORIGIN, DB?, VAPID_*)
├── router.ts                    # Enrutador funcional liviano (match método + path + params)
│
├── security/                    # Invariantes críticas probadas de forma aislada
│   ├── cors.ts                  # Validación estricta ALLOWED_ORIGINS, preflight OPTIONS, Expose-Headers: Link
│   ├── ssrf.ts                  # Allowlist de URLs/hosts para /canvas/download (bloquea http:, localhost, IPs privadas)
│   ├── methodPolicy.ts          # Allowlist de escritura solo en /canvas/api/v1/users/self/favorites/courses/:numericId
│   └── redact.ts                # Utilidad defensiva para garantizar cero logging de secretos
│
├── routes/                      # Controladores HTTP delgados (request → service → Response)
│   ├── health.ts                # [Fase 1] GET /health
│   ├── canvasProxy.ts           # [Fase 1] GET /canvas/api/v1/* + POST/DELETE favoritos + reenvío de Link
│   ├── canvasDownload.ts        # [Fase 1] GET /canvas/download?url=... (validación en cada salto 3xx)
│   ├── push.ts                  # [Fase 3] POST/DELETE/PATCH /push/*
│   ├── calendarFeed.ts          # [Fase 3] GET /calendar/:feedToken.ics
│   └── aiProxy.ts               # [Fase 4] POST /ai/proxy (pass-through stateless)
│
├── services/                    # Lógica de aplicación compartida entre HTTP y Cron
│   ├── canvasUpstream.ts        # Llamadas a CANVAS_ORIGIN con fetchImpl inyectable
│   ├── gradeMonitor.ts          # [Fase 3] Comparación de notas/score_statistics y payloads Push
│   └── webPush.ts               # [Fase 3] Firma VAPID y envío de notificaciones
│
├── db/                          # [Fase 3] Capa D1 aislada
│   ├── migrations/              # Migraciones SQL versionadas para wrangler d1
│   └── repositories.ts          # Funciones de acceso con queries preparadas
│
└── jobs/
    └── scheduled.ts             # [Fase 3] Handler del Cron Trigger (*/15 * * * *) → invoca gradeMonitor
```

Reglas de diseño en `apps/worker`:

- **Pipeline centralizado de seguridad:** cada request atraviesa `CORS preflight/origin` → `router` → `methodPolicy` → `route` → encabezados CORS en respuesta (`Access-Control-Expose-Headers: Link`) → manejo de errores sin filtrar secretos.
- **Anti-SSRF salto a salto en `/canvas/download`:** ejecutar `fetch(..., { redirect: "manual" })` y validar cada cabecera `Location` en respuestas `3xx` con `security/ssrf.ts` (con límite de saltos) antes de seguir la redirección.
- **Inyección de dependencias funcional:** `createWorkerHandler({ fetchImpl, now })` permite probar proxy, redirecciones, cron, push e IA sin red externa.

### 2.4 Evolución por Fases (Sin Código Muerto)

| Fase       | `packages/shared`                                                   | `apps/worker`                                                                                                      | `apps/web`                                                                                                                                                                        |
| ---------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Fase 1** | `grading.ts`, `pagination.ts`, `calendar.ts`, `moduleClassifier.ts` | `env.ts`, `router.ts`, `security/*`, `routes/{health,canvasProxy,canvasDownload}.ts`, `services/canvasUpstream.ts` | `app/*`, `lib/{canvas,storage/preferences,html,theme}`, `ui/*`, `features/{auth,courses,calendar,activity,settings}`                                                              |
| **Fase 2** | `assignmentDiff.ts`                                                 | _(sin cambios)_                                                                                                    | `lib/storage/db.ts`, `lib/pwa/*`, `lib/theme/palettes.ts`, `features/{files,search}` + editor de paletas locales en `features/settings` + capa offline en `lib/canvas/queries.ts` |
| **Fase 3** | Reuso de `grading.ts` y `calendar.ts`                               | `db/*`, `services/{crypto,gradeMonitor,webPush}.ts`, `routes/{push,calendarFeed}.ts`, `jobs/scheduled.ts`          | UI de Push y suscripción `webcal://` en `features/settings` y `features/calendar`                                                                                                 |
| **Fase 4** | Validación estricta de `ExtractedEvaluation[]`                      | `routes/aiProxy.ts`                                                                                                | `features/ai-planner/*` (adaptadores BYOK + flujo en 4 pasos)                                                                                                                     |

### 2.5 Convención Obligatoria: Cero `class` y Cero `new`

En todo el código fuente del repositorio (`apps/web`, `apps/worker` y `packages/shared`) rige una convención estrictamente funcional:

- **Prohibido declarar `class` (salvo errores):** nada de `class`, `extends`, `super`, `this`, ni herencia orientada a objetos (incluyendo `class extends Dexie`), **excepto** subclases de `Error` (`class ... extends Error`) para representar errores tipados de dominio o API.
- **Prohibido usar `new` (salvo errores):** nada de operadores `new` en el código del proyecto, salvo para instanciar subclases de `Error` (`new ...Error(...)`).
- **Alternativas idiomáticas obligatorias:**
  - **Composición y estado encapsulado:** funciones fábrica (`createWorkerHandler`, `createCanvasClient`, `createRouter`, `createAiAdapter`) con _closures_ y objetos planos tipados con `type` / `interface`.
  - **Errores y resultados:** uniones discriminadas (`{ ok: true, data } | { ok: false, error }`) o funciones fábrica de errores planos en lugar de subclases de `Error`.
  - **Primitivas y utilidades sin `new`:** usar literales (`{}`, `[]`), `Response.json(...)`, `URL.parse(...)`, `Object.fromEntries(...)`, `Date.now()` y funciones puras.
  - **Integración con librerías externas:** preferir APIs funcionales o fábricas provistas por las librerías; nunca introducir clases propias para envolver clientes HTTP, repositorios, stores, adaptadores de IA ni esquemas de almacenamiento.

### 2.6 Convención Obligatoria: Variables del Código en Inglés

En todo el código fuente del repositorio (`apps/web`, `apps/worker` y `packages/shared`) todas las variables, constantes, parámetros, funciones, tipos/interfaces, propiedades internas y variables CSS que no se muestren al usuario final deben escribirse en inglés:

- **Identificadores en inglés:** usar nombres descriptivos en inglés (ej. `base20Score`, `favoriteCourses`, `dueAt`, `courseId`, `themePreference`).
- **Excepciones permitidas:** únicamente los textos visibles en pantalla (UI copy, mensajes de error al usuario, etiquetas accesibles), los datos de ejemplo que simulan contenido académico UCAB en `packages/shared/src/fixtures/` y el nombre propio de marca (**Módulo 7** / `Modulo7` / `MODULO7_*`) permanecen en español.

---

## 3. Contratos de Red y Seguridad del Worker Proxy

### 3.1 Rutas del Worker (`apps/worker`)

| Ruta                                              | Método(s)                 | Propósito                                                                                                                                                                                                                                       |
| ------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/health`                                         | `GET`                     | Healthcheck del Worker (`{ ok: true, service: "modulo7-worker" }`)                                                                                                                                                                              |
| `/canvas/api/v1/*`                                | `GET`                     | Proxy CORS estricto hacia `https://modulo7.ucab.edu.ve/api/v1/*`                                                                                                                                                                                |
| `/canvas/api/v1/users/self/favorites/courses/:id` | `POST`, `DELETE`          | Marcar o quitar curso de favoritos en Canvas (única escritura permitida)                                                                                                                                                                        |
| `/canvas/download`                                | `GET`                     | Proxy controlado de descargas de archivos (PDFs, guías) siguiendo redirecciones únicamente hacia dominios permitidos de Canvas/Instructure/S3                                                                                                   |
| `/push/*`                                         | `POST`, `DELETE`, `PATCH` | (Fase 3) Gestión de suscripciones Web Push (VAPID), preferencias de recordatorios opt-in y token cifrado con AES-256-GCM                                                                                                                        |
| `/calendar/:feedToken.ics`                        | `GET`                     | (Fase 3) Feed suscribible `webcal://` opt-in generado desde D1/Canvas (incluye entregas de Canvas y evaluaciones de `aiEvaluations` sincronizadas cuando la opción está activa; excluye eventos eliminados o con más de 1 semana de antigüedad) |
| `/ai/proxy`                                       | `POST`                    | (Fase 4) Pass-through _stateless_ opcional para proveedores BYOK sin CORS en navegador (Anthropic/Claude, endpoints OpenAI-compatible); cero persistencia y cero logging de API keys                                                            |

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
base20Score = (score / pointsPossible) * 20;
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
- `people`: integrantes visibles del curso (docentes y estudiantes) para consulta y búsqueda global offline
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
4. Vista previa editable, guardado en almacenamiento local (`aiEvaluations` en `IndexedDB`, incluyendo `weightPercent`) para mostrarlas en la pestaña de **Calendario** junto a las entregas de Canvas, sincronización con el feed suscribible de Fase 3 si la opción está activa, y acción directa **"Agregar al calendario"** mediante un `.ics` temporal con el color de la materia hacia el calendario predeterminado del dispositivo (sin exportación manual a `.ics`).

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
