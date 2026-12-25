# Plan de Implementación — Integración con Grader

> **Estado:** Planificación técnica aprobada  
> **Alcance:** `apps/web` (Ajustes, Google Drive sync, ExtractEvents, componentes UI) y `packages/shared` (tipos y utilidades puras de mapeo, validación del tope de 100% y deduplicación)  
> **Convenciones obligatorias:** Seguir `docs/architecture.md` — estilo funcional puro (`no class`, `no new`), variables/tipos/constantes internas en inglés y textos visibles de UI en español.

---

## 1. Decisiones de Diseño Acordadas

1. **Materias actuales y sincronización continua:** Se consideran materias actuales los **cursos favoritos** del usuario. Al activar el switch se crean de una vez todas las materias faltantes y, además, se sincroniza automáticamente cuando el usuario marca un nuevo curso como favorito.
2. **Evaluaciones con porcentaje y tope de 100%:** Se sincronizan los eventos ya extraídos que tengan porcentaje válido (`> 0`) y también cada nueva extracción automática o manual. **Módulo 7.5 debe replicar la validación de Grader de límite máximo de 100%** en la suma de porcentajes por materia antes de escribir en `external_changes.json`.
3. **Actualizaciones sin borrado:** Si una evaluación ya sincronizada cambia de título, descripción o porcentaje en Módulo 7.5, se envía la actualización a Grader (respetando el límite de 100%). **Nunca se borran** evaluaciones en Grader aunque se eliminen en Módulo 7.5.
4. **Multi-variante automático (`prod` y `debug`):** No se usa selector de variante activa; los switches de sincronización aplican automáticamente contra **todas las variantes que tengan sus 3 archivos vinculados**.
5. **Creación garantizada de materia para evaluaciones de M7.5:** Las evaluaciones de Módulo 7.5 siempre se asocian a la materia creada/identificada por el ID determinista de Módulo 7.5; si esa materia aún no existe en Grader, se crea automáticamente en el mismo lote antes de agregar sus evaluaciones (sin mezclarse por nombre con materias manuales previas).

---

## 2. Referencia de Grader (Logo y Archivos de Drive)

### 2.1 Logo oficial
Tomado de `DanielCarrenoMar/Grader` (`app/src/main/res/drawable/logo.xml`):
- Vector `512×512` del birrete morado con degradado lineal (`#A344DF` → `#8B23CC` → `#6E1CA1`), contorno `#000000` (`strokeWidth="18.8976"`) y detalles `#FFFFFF`.
- Fondo original del launcher (`ic_launcher_background.xml`): `#FFFFFF`.

### 2.2 Archivos de Google Drive por variante
Cada variante (`prod`: `Grader com.app.grader/data` y `debug`: `Grader com.app.grader.debug/data`) requiere **3 archivos vinculados** mediante Google Picker (`drive.file`):

| Slot lógico | Archivo esperado en `data/` | Uso desde Módulo 7.5 |
| :--- | :--- | :--- |
| `externalChanges` | `external_changes.json` | Lectura y escritura (merge) de operaciones externas (crear materias, crear/actualizar evaluaciones). |
| `courses` | `courses.json` | Lectura de materias existentes en Grader para detectar por ID cuáles ya están creadas. |
| `grades` | `grades.json` | Lectura de evaluaciones existentes en Grader para deduplicar, detectar cambios (título/descripción/porcentaje) y calcular el acumulado de porcentaje (≤ 100%) por materia. |

*(El contrato exacto de nombres de archivo y campos JSON se ajusta de forma tácita a la definición de Grader al momento de implementar.)*

---

## 3. Arquitectura de la Integración

```mermaid
flowchart LR
  subgraph M7["Módulo 7.5 (PWA)"]
    UI["SettingsPage + GraderSettingsPage"]
    Courses["Cursos Favoritos\n(IndexedDB + TanStack Query)"]
    Extract["Motor extractEvents\n(autoExtractService + Modal)"]
    Sync["graderSyncService\n(multi-variante + tope 100% + diff)"]
    DriveClient["graderDriveClient\n(Drive API v3 / drive.file)"]
  end

  subgraph Drive["Google Drive (por cada variante con 3/3 archivos)"]
    F1["courses.json (lectura)"]
    F2["grades.json (lectura)"]
    F3["external_changes.json (lectura + escritura)"]
  end

  UI --> Sync
  Courses --> Sync
  Extract --> Sync
  Sync --> DriveClient
  DriveClient --> F1
  DriveClient --> F2
  DriveClient --> F3
```

### Principios de implementación
- **Scope mínimo (`drive.file`):** Cada archivo se vincula una sola vez con `openGoogleDriveFilePicker`.
- **Idempotencia y merge seguro:** Siempre se ejecuta lectura-merge-escritura sobre `external_changes.json` para no sobrescribir operaciones pendientes que Grader aún no haya consumido.
- **Separación de capas:**
  - `packages/shared/src/grader.ts`: tipos puros, IDs deterministas, filtro de porcentaje, validador del límite de 100% y planificadores de sync (`planGraderCoursesSync`, `planGraderEvaluationsSync`).
  - `apps/web/src/lib/sync/graderService.ts`: persistencia en `localStorage` + `useSyncExternalStore` de los 3 archivos por variante y preferencias de sync.
  - `apps/web/src/lib/sync/graderDriveClient.ts`: operaciones HTTP `GET ?alt=media` y `PATCH ?uploadType=media` contra Google Drive API v3.
  - `apps/web/src/lib/sync/graderSyncService.ts`: orquestación sobre todas las variantes listas (`prod` y/o `debug`).

---

## 4. Fases de Implementación

### Fase 1 — Logo de Grader en Configuración

1. **Crear `apps/web/src/component/GraderLogo.tsx`:**
   - Convertir los `<path>` y `<gradient>` de `Grader/app/src/main/res/drawable/logo.xml` a SVG React (`viewBox="0 0 512 512"`).
   - Usar `useId()` para los IDs de `<linearGradient>` y evitar colisiones en el DOM.
2. **Extender `apps/web/src/features/settings/component/SettingsShared.tsx`:**
   - Permitir ícono personalizado (`customIcon?: ReactNode`) en `SettingsIconBadge` y `SettingsNavRow`, manteniendo compatibilidad con `@phosphor-icons/react`.
3. **Actualizar `apps/web/src/features/settings/SettingsPage.tsx`:**
   - Reemplazar `FolderOpen` en la fila `/settings/grader` por `GraderLogo` sobre un contenedor con contraste limpio en tema claro y oscuro (p. ej. `bg-white ring-1 ring-[var(--surface-border)]/80`).
   - Mostrar estado real en `subtitle`/`value` (ej. variantes listas `prod`/`debug` o conteo de archivos vinculados).
4. **Mostrar `GraderLogo` en `GraderSettingsPage.tsx`:** en la tarjeta superior de la sección.

---

### Fase 2 — Vinculación de los 3 archivos por variante (`prod` y `debug`)

1. **Evolucionar `apps/web/src/lib/sync/graderService.ts`:**
   - Definir `GraderFileKind = "externalChanges" | "courses" | "grades"`.
   - Modelo por variante:
     ```ts
     export interface LinkedGraderVariantFiles {
       externalChanges?: LinkedGraderFile;
       courses?: LinkedGraderFile;
       grades?: LinkedGraderFile;
     }

     export type LinkedGraderFilesMap = Partial<Record<GraderVariant, LinkedGraderVariantFiles>>;
     ```
   - Helper `getReadyGraderVariants(map: LinkedGraderFilesMap): GraderVariant[]` que devuelve las variantes que tienen los **3 archivos vinculados** (`externalChanges`, `courses` y `grades`).
   - **Migración retrocompatible:** Si en `localStorage` (`modulo7:grader-linked-files`) existe el formato antiguo `{ prod: LinkedGraderFile }`, migrarlo automáticamente a `{ prod: { externalChanges: legacyFile } }`.
   - Preferencias de sincronización (`modulo7:grader-sync-config`):
     ```ts
     export interface GraderSyncConfig {
       syncCoursesEnabled: boolean;
       syncEvaluationsEnabled: boolean;
       lastCoursesSyncAt: string | null;
       lastEvaluationsSyncAt: string | null;
     }
     ```
   - Extender `buildGraderPickerConfig(variant, fileKind)` para abrir Google Picker prefiltrado para cada uno de los 3 archivos.
2. **Actualizar `apps/web/src/features/settings/grader/GraderSettingsPage.tsx`:**
   - Mostrar por cada variante (`Grader` y `Grader Debug`) los 3 slots de archivo con su ruta esperada, estado individual (`Vinculado`, `Sin vincular`, advertencia por nombre distinto) y botones `Seleccionar / Cambiar` y `Desvincular`.
   - Mostrar badge de estado por variante (`3/3 listos` vs `X/3 vinculados`).
   - Sección de **Opciones de sincronización** habilitada en cuanto al menos una variante tenga los 3 archivos vinculados, indicando claramente qué variantes se sincronizarán.

---

### Fase 3 — Cliente de Google Drive (`graderDriveClient.ts`)

Crear `apps/web/src/lib/sync/graderDriveClient.ts` (funciones puras):
- `readGraderJsonFile<T>(fileId: string): Promise<T | null>`
  - Usa `googleSession.requireAccessToken()` y `GET https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`.
  - Si el archivo está vacío, devuelve `null`.
  - Traduce errores `401` (`GoogleSessionExpiredError`) y `403`/`404` (archivo movido o sin permiso → pedir re-vinculación).
- `writeGraderJsonFile(fileId: string, payload: unknown): Promise<void>`
  - `PATCH https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media` con `Content-Type: application/json; charset=UTF-8`.

---

### Fase 4 — Sincronización de Materias Actuales (Favoritos, sin duplicados)

1. **Lógica pura en `packages/shared/src/grader.ts`:**
   - `buildGraderCourseExternalId(canvasCourseId: number): string` → identificador determinista (ej. `m7_course_${canvasCourseId}`).
   - `planGraderCoursesSync({ currentCourses, existingGraderCourses, pendingExternalChanges })`:
     - Construye un `Set` con los `externalId` ya presentes en `courses.json` y en `external_changes.json`.
     - Encola en batch solo las materias actuales cuyo `externalId` no exista en ninguno de los dos orígenes.
     - Devuelve `{ coursesToCreate, skippedCount, nextExternalChanges }`.
2. **Orquestación en `apps/web/src/lib/sync/graderSyncService.ts`:**
   - `syncCurrentCoursesToGrader(currentCourses?: readonly CanvasCourse[])`:
     - Obtiene las variantes listas con `getReadyGraderVariants(...)`.
     - Si no se reciben `currentCourses`, carga `getStoredFavoriteCourses()` desde IndexedDB.
     - Para cada variante lista, lee `courses.json` y `external_changes.json`, ejecuta `planGraderCoursesSync` y escribe `external_changes.json` solo si hay materias nuevas.
     - Si una variante falla, registra el error sin bloquear el resto de variantes listas y devuelve un resumen agregado.
3. **Disparadores:**
   - **Al activar el switch "Sincronizar materias con Grader"** en `GraderSettingsPage.tsx`: ejecución inmediata de `syncCurrentCoursesToGrader()` con feedback vía toast.
   - **Al agregar un nuevo curso favorito** en `useToggleFavoriteCourseMutation` (`apps/web/src/features/courses/coursesService.ts`): cuando `nextFavorite === true` y `syncCoursesEnabled === true`, ejecutar sincronización en segundo plano (best-effort).
   - **Botón manual** `"Sincronizar materias ahora"` en `GraderSettingsPage.tsx`.

---

### Fase 5 — Sincronización de Evaluaciones con Porcentaje y Tope de 100%

1. **Reglas puras en `packages/shared/src/grader.ts`:**
   - **Filtro estricto de porcentaje (`isSyncableGraderEvaluation`):**
     - `isActiveCustomEvent(event)` debe ser `true` (ignora eliminados; nunca se propagan borrados a Grader).
     - `typeof event.courseId === "number"` y `event.title.trim().length > 0`.
     - `typeof event.weightPercent === "number" && Number.isFinite(event.weightPercent) && event.weightPercent > 0 && event.weightPercent <= 100`.
     - Cualquier evento sin porcentaje (`null`, `undefined` o `<= 0`) se descarta.
   - **ID determinista de evaluación (`buildGraderEvaluationExternalId`):**
     - Basado en `event.id` (`m7_eval_${event.id}`).
   - **Garantía de materia M7.5:**
     - Cada evaluación apunta al `courseExternalId` de Módulo 7.5 (`buildGraderCourseExternalId(event.courseId)`).
     - Si esa materia aún no existe en `courses.json` ni en `pendingExternalChanges`, se agrega automáticamente su operación de creación al inicio del mismo lote antes de las evaluaciones.
   - **Validación del límite máximo de 100% por materia (`MAX_COURSE_WEIGHT_PERCENT = 100`):**
     - Para cada materia, calcular el total actual sumando los pesos de las evaluaciones en `grades.json` + las pendientes en `external_changes.json` (sin contar doble un mismo `externalId`).
     - **Caso actualización** (el `externalId` ya existe en `grades.json` o `external_changes.json`):
       - Detectar si cambió `title`, `description` (`event.description?.trim() ?? ""`) o `weightingPercentage`.
       - Si no cambió nada → omitir.
       - Si cambió el porcentaje, verificar `currentCourseTotal - previousWeight + nextWeight <= 100` (con tolerancia de punto flotante `1e-6`).
         - Si cabe dentro del 100%: emitir operación de actualización con los nuevos `title`, `description` y `weightingPercentage`, y actualizar `currentCourseTotal`.
         - Si excede el 100%: si cambiaron `title` o `description`, actualizar solo metadatos manteniendo el peso anterior (o reportar la evaluación como bloqueada por tope de 100% según corresponda).
     - **Caso creación** (el `externalId` no existe todavía):
       - Ordenar candidatos de la materia de forma determinista (por fecha ascendente y luego ID).
       - Solo encolar la creación si `currentCourseTotal + candidate.weightPercent <= 100 + 1e-6`.
       - Si excede el 100%, omitirla e incrementar `skippedOverWeightLimitCount` junto con el detalle del curso para informar al usuario.
   - **Campos enviados por evaluación:**
     - `externalId`, `courseExternalId` (y `courseId` interno si ya existe en `courses.json`), `title`, `description` (`string`, `""` si está vacía), `weightingPercentage`, y `gradePercentage: null` solo en creación (nunca sobrescribir una nota ya ingresada en Grader al actualizar).
2. **Orquestación en `apps/web/src/lib/sync/graderSyncService.ts`:**
   - `syncEvaluationsToGrader(options?: { events?: readonly CustomCalendarEvent[] })`:
     - Itera sobre todas las variantes con 3/3 archivos vinculados (`getReadyGraderVariants`).
     - Obtiene los eventos activos de `localCalendarRepository.getSnapshot().customEvents` (o el subconjunto recibido tras una extracción) y los cursos actuales.
     - Lee `courses.json`, `grades.json` y `external_changes.json`, ejecuta `planGraderEvaluationsSync` y escribe `external_changes.json` solo si hubo creaciones o actualizaciones.
     - Devuelve resumen `{ createdCount, updatedCount, skippedUnchangedCount, ignoredWithoutWeightCount, skippedOverWeightLimitCount }`.
3. **Hooks automáticos y UI:**
   - **Al activar el switch "Sincronizar evaluaciones con Grader"** en `GraderSettingsPage.tsx`: sincroniza de inmediato los eventos con porcentaje ya extraídos y muestra resumen en toast (incluyendo aviso si alguna evaluación se omitió por superar el límite de 100%).
   - **Post-extracción automática** en `apps/web/src/features/ai/extractEvents/autoExtractService.ts` (`persistCourseExtractedEvents`): si `syncEvaluationsEnabled` está activo, dispara `syncEvaluationsToGrader({ events: nextEvents })` en segundo plano (best-effort).
   - **Post-extracción manual** en `apps/web/src/features/ai/extractEvents/AiEvaluationExtractorModal.tsx`: dispara el mismo hook al guardar eventos extraídos.
   - **Botón manual** `"Sincronizar evaluaciones ahora"` en `GraderSettingsPage.tsx`.

---

## 5. Resumen de Archivos a Crear y Modificar

| Archivo | Acción | Responsabilidad |
| :--- | :--- | :--- |
| `packages/shared/src/grader.ts` | Crear | Tipos de contrato Grader, IDs anti-duplicado, filtro por porcentaje, validación de tope 100% por materia y planificadores puros de sync. |
| `packages/shared/src/grader.test.ts` | Crear | Tests unitarios de deduplicación, actualizaciones sin borrado, creación automática de materia, filtrado de eventos sin porcentaje y límite de 100%. |
| `packages/shared/src/index.ts` | Modificar | Exportar tipos y helpers de `grader.ts`. |
| `apps/web/src/component/GraderLogo.tsx` | Crear | Logo SVG oficial de Grader convertido desde `logo.xml`. |
| `apps/web/src/features/settings/component/SettingsShared.tsx` | Modificar | Soporte de `customIcon` en `SettingsIconBadge` y `SettingsNavRow`. |
| `apps/web/src/features/settings/SettingsPage.tsx` | Modificar | Reemplazar `FolderOpen` por `GraderLogo` y reflejar estado multi-variante. |
| `apps/web/src/lib/sync/graderService.ts` | Modificar | 3 archivos por variante, migración legacy, helper `getReadyGraderVariants` y store de preferencias. |
| `apps/web/src/lib/sync/graderDriveClient.ts` | Crear | Lectura y escritura JSON en Google Drive API v3 (`drive.file`). |
| `apps/web/src/lib/sync/graderSyncService.ts` | Crear | Orquestación de sincronización de materias y evaluaciones sobre todas las variantes listas. |
| `apps/web/src/features/settings/grader/GraderSettingsPage.tsx` | Modificar | UI para los 3 archivos por variante, switches de sincronización y acciones manuales. |
| `apps/web/src/features/ai/extractEvents/autoExtractService.ts` | Modificar | Hook post-extracción automática hacia Grader. |
| `apps/web/src/features/ai/extractEvents/AiEvaluationExtractorModal.tsx` | Modificar | Hook post-guardado manual de evaluaciones hacia Grader. |
| `apps/web/src/features/courses/coursesService.ts` | Modificar | Hook al marcar un nuevo curso favorito cuando `syncCoursesEnabled` está activo. |
| `apps/web/src/features/settings/grader/GraderSettingsPage.test.tsx` | Modificar | Tests de vinculación de 3 archivos, migración legacy y switches. |
| `apps/web/src/lib/sync/graderSyncService.test.ts` | Crear | Tests de integración multi-variante con mocks de Drive API v3, IndexedDB y calendario. |

---

## 6. Criterios de Aceptación y Verificación

1. **Logo en Ajustes:** `SettingsPage` renderiza `GraderLogo` en la entrada de Grader.
2. **Vinculación 3/3 y migración:** Migra vinculaciones antiguas de `external_changes.json` sin pérdida y sincroniza contra todas las variantes que tengan sus 3 archivos vinculados.
3. **Materias sin duplicados:** Activar el switch crea solo los favoritos faltantes; re-activar el switch o marcar favoritos ya sincronizados genera 0 duplicados; marcar un nuevo favorito lo sincroniza automáticamente.
4. **Evaluaciones con porcentaje, actualización sin borrado y límite de 100%:**
   - Solo se sincronizan eventos con `weightPercent > 0`, enviando título, descripción y porcentaje.
   - Si la materia de M7.5 aún no existe en Grader, se crea automáticamente en el mismo lote antes de sus evaluaciones.
   - Cambios de título, descripción o porcentaje actualizan la evaluación existente sin tocar `gradePercentage` ni borrar evaluaciones eliminadas en M7.5.
   - Ninguna creación o actualización permite que la suma de porcentajes de una materia supere `100%`; los excesos se omiten y se reportan al usuario.
5. **Validación automática:**
   ```bash
   pnpm --filter @modulo7/shared test
   pnpm --filter @modulo7/web test
   pnpm typecheck
   pnpm lint
   ```
