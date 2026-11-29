# Fase 4 — Extracción de Evaluaciones con IA (BYOK Multiproveedor) y Entrega Multiarchivo de Tareas

## Objetivo

Permitir al estudiante extraer cronogramas de evaluación (título, fecha y porcentaje) desde documentos del curso usando su propia API Key (BYOK) compatible con múltiples proveedores, cargarlos en su calendario local y agregarlos directamente a su calendario predeterminado; además de habilitar la entrega directa de tareas y evaluaciones desde la aplicación con selección múltiple simultánea de archivos (en lugar de subir uno por uno como en Módulo 7).

## Requisitos Funcionales

1. **Configuración BYOK Multiproveedor (solo en dispositivo):**
   - Soporte para **Gemini**, **OpenRouter**, **OpenAI**, **Anthropic / Claude** y proveedores **OpenAI-compatible / OpenCode / Custom** (`baseUrl`, `model`, `apiKey`).
   - Almacenamiento local exclusivo; pass-through _stateless_ opcional `/ai/proxy` en el Worker para proveedores que bloquean CORS en navegador (cero persistencia, cero logging).
2. **Flujo en 4 pasos:**
   - **Paso 1 (Detección económica de candidatos):** Prioriza archivos por nombre (_plan de evaluación, cronograma, sílabo, programa_), texto de Syllabus/Páginas HTML y PDFs ya descargados (con detección local de fechas mediante `PDF.js` + regex). Permite escanear otros PDFs bajo demanda.
   - **Paso 2 (Selección explícita):** El estudiante marca únicamente los documentos que desea enviar a la IA para controlar el consumo de su API Key.
   - **Paso 3 (Extracción estructurada):** Respuesta validada en JSON con `{ title, date, weightPercent, notes? }[]`, tolerando errores de formato con mensajes claros.
   - **Paso 4 (Revisión, carga en calendario local e integración con calendario predeterminado):** Vista previa editable para corregir fechas/porcentajes (`weightPercent`), guardar y cargar las fechas y porcentajes en almacenamiento local (`IndexedDB`) para que se muestren en la pestaña de **Calendario** junto con las entregas de Canvas, ofrecer la acción directa de **"Agregar al calendario"** mediante un `.ics` temporal con el color de la materia (sin exportación manual a `.ics`), y sincronizarlas automáticamente en el feed suscribible (Fase 3) si la opción de sincronización con el calendario está activa.
3. **Entrega Multiarchivo en Evaluaciones/Tareas (Canvas File Upload API):**
   - **Referencia oficial:** [Canvas LMS REST API](https://developerdocs.instructure.com/services/canvas) (flujo de subida de archivos en 3 pasos + creación de entrega).
   - **Interfaz multiarchivo (`apps/web`):**
     - En `apps/web/src/features/courses/AssignmentDetailView.tsx`, cuando `assignment.submission_types?.includes("online_upload")` y la evaluación no esté bloqueada, mostrar un selector/área de carga que permita **seleccionar múltiples archivos a la vez** (`multiple` + arrastrar y soltar) en lugar de agregar archivos uno por uno como exige Módulo 7.
     - Permitir gestionar la cola antes de enviar (agregar más archivos al lote, eliminar elementos individuales, validar extensiones permitidas usando `allowed_extensions` de `CanvasAssignment`, y mostrar estado/progreso por archivo durante la carga).
     - Mantener `ExternalRedirectCard` para otros tipos de entrega (como quizzes o herramientas externas) o tareas bloqueadas.
   - **Orquestación vía Worker (evitando CORS y protegiendo credenciales):**
     - **Paso 1 (Pre-registro por archivo):** Por cada archivo del lote, solicitar parámetros de subida a `POST /api/v1/courses/:course_id/assignments/:assignment_id/submissions/self/files` para obtener `upload_url`, `upload_params` y `file_param`.
     - **Pasos 2 y 3 (Subida multipart y confirmación en `POST /canvas/upload`):** El Worker recibe `upload_url`, `upload_params` y el archivo; valida `upload_url` reutilizando el patrón SSRF de `apps/worker/src/security/ssrf.ts` (`validateDownloadUrl` / `ALLOWED_DOWNLOAD_HOST_PATTERNS`), realiza el `POST` multipart hacia el almacenamiento externo **sin** cabecera `Authorization`, y sigue el redirect de confirmación reenviando `Authorization` únicamente si el `Location` coincide con `CANVAS_ORIGIN` (`shouldForwardAuthorization`).
     - **Entrega consolidada:** Al confirmarse todos los archivos y obtener sus `id`, realizar un único `POST /api/v1/courses/:course_id/assignments/:assignment_id/submissions` enviando `submission[submission_type]=online_upload` junto con el arreglo completo `submission[file_ids][]`.
   - **Cambios técnicos por capa:**
     - **Worker (`apps/worker`):**
       - Ampliar `apps/worker/src/security/methodPolicy.ts` para permitir `POST` en `.../assignments/:id/submissions/self/files` y `.../assignments/:id/submissions`.
       - Pasar `body: request.body` en `apps/worker/src/services/canvasUpstream.ts` cuando la petición tenga cuerpo.
       - Añadir la ruta dedicada `POST /canvas/upload` con validación SSRF, envío multipart sin token y redirección autenticada solo hacia `CANVAS_ORIGIN`.
     - **Shared (`packages/shared`):**
       - Añadir en `packages/shared/src/types/canvas.ts` los tipos de la respuesta del Paso 1 (`upload_url`, `upload_params`, `file_param`), el payload/respuesta de creación de `CanvasSubmission` y el campo `allowed_extensions` en `CanvasAssignment`.
     - **Web (`apps/web`):**
       - Añadir los métodos del flujo multiarchivo y entrega en `apps/web/src/lib/canvas/client.ts` e integrarlos en `apps/web/src/features/courses/AssignmentDetailView.tsx`.

## Criterio de Aceptación (TDD)

- Tests de detección de candidatos con fechas, adaptadores de proveedores BYOK, validación de salida estructurada, pass-through `/ai/proxy` sin fugas y flujo de edición, carga en calendario local, acción directa al calendario predeterminado (sin exportación manual a `.ics`) y sincronización opcional con el feed de Fase 3.
- Tests de entrega multiarchivo: política de métodos en `methodPolicy.ts` (permitiendo `POST` solo en las rutas de subida/entrega), reenvío de `body` en `canvasUpstream.ts`, ruta `POST /canvas/upload` (validación SSRF de `upload_url`, omisión de `Authorization` en el POST a storage externo y reenvío de `Authorization` solo en redirects a `CANVAS_ORIGIN`), validación de `allowed_extensions`, selección múltiple simultánea en UI y envío consolidado de `file_ids[]`.
- `pnpm verify` termina con código de salida `0`.
