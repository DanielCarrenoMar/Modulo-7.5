# External Services Integration — Google Drive, Notebook, Chat (Bandeja de Entrada), Calendario Compartido y Eventos Personalizados

Objective: Diseñar e implementar la integración con servicios externos (Google Drive y exportación a cuaderno de Notebook), la migración de almacenamiento remoto a `user_id` + `last_seen_at` (actualizado cada 24h) y eventos personalizados sin código legacy con creación manual, la reubicación de Novedades al header con indicador de no leídos usando su propio campo `last_seen_activity_at`, y la nueva sección de Chat estilo Telegram sobre la Bandeja de Entrada de Canvas con soporte para compartir calendarios.
Branch: feat/external-services-integration | Delivery: ask-on-risk | Runner: `pnpm verify`
Methodology: **TDD estricto en 2 vueltas** — Vuelta 1: escribir primero **todos** los tests (RED) para `S1`–`S7` antes de implementar; Vuelta 2: implementar el código de producción (GREEN + REFACTOR) hasta que `pnpm verify` pase con código de salida `0`.

## Specs

- S1: **Página de configuración "Google Drive", sesión y duplicación de sincronización de documentos**:
  - Crear una página dedicada de configuración llamada **Google Drive** (p. ej. `/settings/google-drive`, enlazada desde `apps/web/src/features/settings/SettingsPage.tsx`).
  - Mostrar en esa misma página el **estado de la sesión de Google Drive** (activa o inactiva, con opción para iniciar/cerrar sesión mediante OAuth con alcance mínimo `drive.file`).
  - Incluir dentro de esa página el control para **activar la duplicación de descargas de documentos en Google Drive**; al activarlo, si no existe una sesión activa de Drive, debe lanzar/mostrar el flujo para **iniciar sesión en Google Drive**.
  - **Límite de MB independiente**: configurar en esta misma página un límite máximo de descarga por archivo en MB exclusivo para Google Drive (separado de `autoDownloadLimitMb` del almacenamiento local en IndexedDB).
  - **Regla global de estructura**: todos los documentos y carpetas que guarde la app en Google Drive deben ubicarse dentro de una carpeta raíz llamada exactamente `modulo 7.5` (p. ej. `modulo 7.5/<Curso>`), evitando re-subidas innecesarias de archivos ya sincronizados.

- S2: **Exportar curso a un cuaderno de Notebook**:
  - Botón en la vista de detalle del curso (`apps/web/src/features/courses/CourseDetailPage.tsx`) para exportar el curso a un cuaderno de Notebook (NotebookLM / flujo basado en fuentes de Google Drive).
  - **Regla de origen de archivos**:
    - Si está activa la duplicación de documentos en Google Drive (`S1`), **reutilizar los archivos ya sincronizados del curso** dentro de `modulo 7.5` para crear/alimentar el cuaderno sin duplicar copias.
    - Si **no** está activa la duplicación en Drive, crear una **carpeta específica del cuaderno** dentro de `modulo 7.5` (p. ej. `modulo 7.5/<Cuaderno - Curso>`) y subir allí los documentos seleccionados del curso para generar el cuaderno.

- S3: **Registro remoto en D1 con `user_id` y `last_seen_at` (cada 24h) + actualización de disclaimer (opt-in estricto)**:
  - Actualizar `apps/worker/src/db/schema.sql`, `apps/worker/src/db/repositories.ts` y `apps/worker/src/routes/pushAndCalendar.ts` para sustituir el registro actual basado en guardar `encrypted_pat` por un registro identificado por `user_id` y agregar el campo `last_seen_at` (ISO-8601).
  - **Regla de actualización de `last_seen_at`**: `last_seen_at` solo se actualiza cuando está vacío o han transcurrido **al menos 24 horas** desde su último valor registrado.
  - **Privacidad opt-in**: solo se crea, consulta o actualiza el registro remoto (incluido `last_seen_at`) si el usuario tiene activado explícitamente el almacenamiento remoto (`serverSyncEnabled`).
  - **Actualizar el disclaimer de almacenamiento remoto**: actualizar el modal de consentimiento y la lista `SHARED_DATA_ITEMS` en `apps/web/src/features/settings/SettingsPage.tsx` para reflejar con precisión qué se guarda ahora en el servidor (`user_id`, `last_seen_at` actualizado cada 24h, `last_seen_activity_at`, eventos personalizados, eventos eliminados, colores de materias y preferencias/push según corresponda) y eliminar cualquier mención obsoleta al guardado del token cifrado o a "eventos de IA".
  - _Nota técnica a validar antes de implementar_: revisar el impacto en los jobs en segundo plano del Worker que hoy leen `encrypted_pat` (`gradeMonitor.ts` y feed `.ics` sin sesión) para definir cómo desacoplarlos o degradarlos al dejar de almacenar el PAT cifrado.

- S4: **Eventos personalizados (sin código legacy) + creación manual en Calendario**:
  - Renombrar y migrar completamente el concepto de eventos de IA a **eventos personalizados** en toda la pila, **sin dejar código legacy ni aliases de compatibilidad en el frontend ni en el backend**:
    - D1 (`apps/worker/src/db/schema.sql`, `apps/worker/src/db/repositories.ts`, `apps/worker/src/routes/pushAndCalendar.ts`): reemplazar `ai_evaluations_json` por `custom_events_json` y `aiEvaluations` por `customEvents` sin mantener columnas ni propiedades legacy.
    - Tipos y utilidades compartidas (`packages/shared/src/types/domain.ts`, `calendar.ts`): reemplazar `LocalAiEvaluation`, `source: "ai_evaluation"`, `isAiEvaluationEventUid`, `parseAiEvaluationIdFromUid`, `aiEvaluationsToCalendarEvents` por equivalentes de eventos personalizados (`CustomCalendarEvent`, `source: "custom_event"`, `isCustomEventUid`, `parseCustomEventIdFromUid`, `customEventsToCalendarEvents`).
    - Frontend (`apps/web/src/lib/storage/db.ts`, `offlineSync.ts`, `useCalendarEvents.ts`, `AiEvaluationExtractorModal.tsx`, `AppShell.tsx`, `SettingsPage.tsx`): reemplazar la tabla/almacén, query keys y helpers por los nombres de eventos personalizados sin código legacy; los eventos extraídos por IA y los creados manualmente se guardan en la misma tabla/campo de eventos personalizados.
  - Agregar un **botón en `CalendarPage.tsx` para crear eventos manualmente** con un formulario/modal que capture:
    - Título (`title`, requerido)
    - Descripción (`description`, opcional)
    - Fecha (`date` / `dueAt`, requerida)
    - Porcentaje (`weightPercent`, opcional, 0–100)
    - Materia asociada (opcional, para color y agrupación).

- S5: **Reubicación de Novedades al header con indicador de no leídos usando `last_seen_activity_at`**:
  - Quitar Novedades (`ActivityFeedPage`) de la barra de navegación principal (`BottomNav.tsx`) y ubicar su icono (campana) en el header (`apps/web/src/app/layout/AppShell.tsx`) **inmediatamente a la derecha del icono de Buscar**.
  - Mostrar un **círculo indicador con el color primario de la paleta (`var(--brand-primary)`)** sobre el icono cuando haya novedades con timestamp posterior a la última vez que se vieron las novedades.
  - **Campo propio independiente**: **no** usar `last_seen_at`; utilizar un campo propio en inglés llamado `last_seen_activity_at`:
    - Se guarda y calcula en local (`localStorage` / IndexedDB) al visitar Novedades.
    - Si el almacenamiento remoto está activo (`S3`), se sincroniza en su propia columna `last_seen_activity_at` en D1 (`users.last_seen_activity_at`), sin estar sujeto al límite de 24 horas de `last_seen_at`.

- S6: **Sección de Chat estilo Telegram sobre Bandeja de Entrada de Canvas**:
  - Ocupar el espacio que tenía Novedades en `BottomNav.tsx` y `router.tsx` con la nueva sección **Chat** (`/chat`, `/chat/:conversationId`).
  - Diseño estilo **Telegram**: lista de chats únicos por persona (avatar, nombre, último mensaje, fecha/hora, indicador de no leídos), vista de conversación con burbujas de texto diferenciadas (enviados/recibidos), compositor inferior y selector de contactos (compañeros y docentes de los cursos vía `/api/v1/search/recipients`).
  - Backend / Proxy: habilitar en `apps/worker/src/security/methodPolicy.ts` los métodos necesarios para Canvas Conversations (`GET`/`POST` en `/canvas/api/v1/conversations`, `POST` en `/canvas/api/v1/conversations/:id/add_message`, `PUT` en `/canvas/api/v1/conversations/:id` si se marca como leído).
  - Alcance inicial: **solo mensajes de texto** (más las tarjetas interactivas de calendario compartido de `S7`).

- S7: **Compartir calendario mediante Bandeja de Entrada y desde el Chat**:
  - Definir un **formato de mensaje estructurado y versionado** (resumen legible en texto plano + bloque serializado delimitado con los eventos a compartir) enviado a través de Canvas Conversations.
  - Si el destinatario abre el mensaje dentro de Módulo 7.5 (en el Chat), la app detecta el formato estructurado y renderiza una **tarjeta interactiva con un botón "Agregar al calendario"** que importa esos eventos a sus eventos personalizados (`S4`), con prevención de duplicados y confirmación visual.
  - Integrar la opción **"Compartir calendario"** directamente dentro de cada conversación del Chat (permitiendo elegir eventos específicos, una materia o todo el calendario).

- S8: **Flujo TDD estricto en 2 vueltas y verificación final**:
  - **Vuelta 1 (RED)**: redactar primero la suite completa de pruebas en `packages/shared`, `apps/worker` y `apps/web` cubriendo `S1`–`S7` antes de escribir la implementación productiva, confirmando que las pruebas nuevas fallen por funcionalidad aún no implementada.
  - **Vuelta 2 (GREEN + REFACTOR)**: implementar el código productivo por módulos hasta poner toda la suite en verde y lograr que `pnpm verify` (`pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build`) finalice con código de salida `0`.

## Tasks

### Vuelta 1 — TDD: Suite completa de tests (RED)

- T1 [S3, S4, S5, S6, S7, S8] (done) — **Tests de `packages/shared` y `apps/worker`**:
  - Tests de `CustomCalendarEvent` (sin símbolos legacy), serialización/parsing del mensaje de calendario compartido, `methodPolicy.ts` para Canvas Conversations, esquema/repositorio D1 (`user_id`, `last_seen_at` con ventana de 24h, `last_seen_activity_at`, `custom_events_json`, opt-in estricto sin `encrypted_pat`).
- T2 [S1, S2, S3, S4, S5, S6, S7, S8] (done) — **Tests de `apps/web`**:
  - Tests de página **Google Drive** (estado de sesión activa/inactiva, activar duplicación disparando login si está inactiva, límite de MB independiente, carpeta raíz `modulo 7.5`).
  - Tests de **Exportar a Notebook** en `CourseDetailPage` (reutiliza carpeta sincronizada si duplicación Drive está activa; crea carpeta específica del cuaderno en `modulo 7.5` si no lo está).
  - Tests del **disclaimer actualizado** de almacenamiento remoto en `SettingsPage`.
  - Tests de **Eventos personalizados** (sin código legacy) y **creación manual** en `CalendarPage` (título, descripción, fecha, porcentaje).
  - Tests de **Novedades en header** (icono a la derecha de Buscar, punto `var(--brand-primary)`, cálculo local y sincronización remota con `last_seen_activity_at`).
  - Tests de **Chat estilo Telegram** (pestaña en `BottomNav`, conversaciones de texto, opción "Compartir calendario" y tarjeta con botón "Agregar al calendario").
  - Confirmar estado RED inicial de los tests nuevos antes de pasar a la Vuelta 2.

### Vuelta 2 — Implementación (GREEN + REFACTOR)

- T3 [S3, S4, S5, S6, S7] (done) — **Shared & Worker**: implementar `CustomCalendarEvent` (removiendo por completo código/tipos legacy), formato de calendario compartido, esquema D1 y repositorio (`user_id`, `last_seen_at` cada 24h, `last_seen_activity_at`, `custom_events_json`), rutas de `pushAndCalendar.ts` y `methodPolicy.ts` para Canvas Conversations.
- T4 [S3, S4] (done) — **Eventos personalizados, creación manual y disclaimer en Web**: migrar IndexedDB, `offlineSync.ts`, `useCalendarEvents.ts`, `AiEvaluationExtractorModal.tsx` eliminando todo código legacy, agregar botón y modal de creación manual en `CalendarPage.tsx`, y actualizar el disclaimer de almacenamiento remoto en `SettingsPage.tsx`.
- T5 [S5] (done) — **Novedades en header e indicador de no leídos**: mover acceso a `/activity` a la derecha de Buscar en `AppShell.tsx`, añadir indicador circular en `var(--brand-primary)` y conectar `last_seen_activity_at` local + sincronización remota condicionada a `serverSyncEnabled`.
- T6 [S6, S7] (done) — **Chat estilo Telegram + compartir calendario**: crear `apps/web/src/features/chat/` y cliente Canvas Conversations en `apps/web/src/lib/canvas/client.ts`, reemplazar Novedades por Chat en `BottomNav.tsx` y `router.tsx`, e implementar el flujo de compartir calendario desde el chat y el botón "Agregar al calendario".
- T7 [S1, S2] (done) — **Página Google Drive y exportación a Notebook**: crear la página de configuración **Google Drive** (estado de sesión activa/inactiva, toggle de duplicación que dispara inicio de sesión, límite de MB independiente, carpeta raíz `modulo 7.5`) y el botón de exportar curso a cuaderno de Notebook en `CourseDetailPage.tsx` respetando ambas ramas (duplicación activa vs carpeta específica del cuaderno).
- T8 [S8] (done) — **Verificación final**: ejecutar `pnpm verify` (`lint`, `format:check`, `typecheck`, `test`, `build`) hasta pasar con código de salida `0`.

## Log

- L1: Creación del documento de implementación `odd/tasks/externalServicesIntegration.md` a partir de los requerimientos iniciales y el análisis de la arquitectura actual (`apps/worker`, `apps/web`, `packages/shared`).
- L2: Refinamiento de specs y tareas: página dedicada **Google Drive** con estado de sesión y login al activar duplicación (`S1`), throttling de 24h para `last_seen_at` y actualización del disclaimer de almacenamiento remoto (`S3`), cero código legacy en front y back para el cambio a eventos personalizados (`S4`), campo independiente `last_seen_activity_at` para novedades (`S5`), y ejecución en **TDD estricto en 2 vueltas** (Vuelta 1: todos los tests RED; Vuelta 2: implementación GREEN + `pnpm verify`).
- L3: Completada Vuelta 1 (RED) — `T1` y `T2` implementados y verificados en estado RED (`packages/shared`: 6/6 failed, `apps/worker`: 5/6 failed + 1 negative allowlist check passed, `apps/web`: 16/16 failed), con `oxlint`, `oxfmt` y `pnpm typecheck` pasando con 0 errores.
- L4: Completada Vuelta 2 (GREEN + REFACTOR) — `T3`–`T8` implementados y verificados con `pnpm verify` finalizando con código de salida `0` (`oxlint`, `oxfmt --check`, `pnpm -r typecheck`, `pnpm -r test`, `pnpm -r build`).
