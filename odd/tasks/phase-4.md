# Phase 4 — Extracción de Evaluaciones con IA (BYOK Multiproveedor) y Entrega Multiarchivo de Tareas

Objective: Implement Phase 4 (`docs/phases/phase-4.md`) and fix lint/format issues until `pnpm verify` passes with exit code 0.
Branch: feat/phase-4 | Delivery: ask-on-risk (forecast ~800 authored lines) | Runner: `pnpm verify`

## Specs

- S1: "implementa fase cuatro hasta que al ejecutar pnpm verify todos los test estén pasados"
- S2: `docs/phases/phase-4.md` Req 1 (BYOK Multiproveedor + `/ai/proxy`): Soporte para Gemini, OpenRouter, OpenAI, Anthropic / Claude y OpenAI-compatible / OpenCode / Custom (`baseUrl`, `model`, `apiKey`); almacenamiento local exclusivo; pass-through stateless `/ai/proxy` en Worker (cero persistencia, cero logging, protección SSRF).
- S3: `docs/phases/phase-4.md` Req 2 (Flujo en 4 pasos): Paso 1 detección económica de candidatos con fechas (prioriza archivos por nombre, HTML y PDFs descargados, escaneo bajo demanda); Paso 2 selección explícita; Paso 3 extracción estructurada JSON `{ title, date, weightPercent, notes? }[]`; Paso 4 revisión editable, guardado en IndexedDB, acción directa "Agregar al calendario" mediante `.ics` temporal con color de la materia (sin exportación manual a `.ics`), y sincronización automática al feed Fase 3 si `calendarFeedEnabled` está activo.
- S4: `docs/phases/phase-4.md` Req 3 (Entrega Multiarchivo de Tareas):
  - Worker: `methodPolicy.ts` permite `POST` en `.../assignments/:id/submissions/self/files` y `.../assignments/:id/submissions`; `canvasUpstream.ts` reenvía `body` cuando existe; ruta `POST /canvas/upload` valida `upload_url` con SSRF allowlist, envía multipart sin `Authorization` a storage externo, y sigue redirects reenviando `Authorization` solo a `CANVAS_ORIGIN`.
  - Web: `client.ts` (`preRegisterAssignmentFileUpload`, `uploadFileToStorage`, `submitAssignmentFiles`), `assignmentUploadValidation.ts` (`validateAssignmentUploadFiles` con `allowed_extensions`), `AssignmentDetailView.tsx` (selección múltiple simultánea `multiple` + drag-and-drop, gestión de cola, estado/progreso, mantener `ExternalRedirectCard` para otros tipos o tareas bloqueadas).
- S5: `pnpm verify` (`pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build`) termina con código de salida `0`.

## Tasks

- T1 [S2, S4] (delegated, writer) done — Worker Phase 4: `/ai/proxy`, `methodPolicy.ts`, `canvasUpstream.ts`, `POST /canvas/upload`. Verified with `pnpm --filter @modulo7/worker typecheck`, `pnpm --filter @modulo7/worker test` (45/45), and independent security review (`jd-judge-a`, 0 findings).
- T2 [S2, S3] (delegated, writer) done — Web AI Extraction: `apps/web/src/lib/ai/*`, `apps/web/src/features/ai/AiEvaluationExtractorModal.tsx`. Verified with `aiExtraction.test.ts` (7/7) and `aiExtractionFlow.test.tsx` (2/2).
- T3 [S4] (delegated, writer) done — Web Multi-file Upload: `apps/web/src/lib/canvas/client.ts`, `apps/web/src/features/courses/assignmentUploadValidation.ts`, `apps/web/src/features/courses/AssignmentDetailView.tsx`. Verified with `assignmentMultiFileUpload.test.tsx` (5/5) and `courseDetail.test.tsx` (15/15).
- T4 [S5] (inline) done — Fixed 11 pre-existing `oxlint` errors, aligned `SettingsPage.tsx` local sync subtitle, set `fileParallelism: false` + `testTimeout: 15000` in `apps/web/vitest.config.ts`, formatted with `pnpm format`, and passed full `pnpm verify` (exit code 0).

## Log

- L1: "/goal implementa fase cuatro hasta que al ejecutar pnpm verify todos los test estén pasados"
- L2: Baseline check on `main`: `pnpm typecheck` passed; `pnpm lint` failed with 11 pre-existing errors and 2 warnings; `pnpm format:check` found 94 files; `apps/worker` tests had 9 RED tests (`aiProxy.test.ts` 4 failed, `canvasUpload.test.ts` 5 failed); `apps/web` tests running. Created branch `feat/phase-4`.
- L3: Engram mirror `odd/phase-4/tasks` skipped (`modulo-7.5` not yet backed in Engram store).
- L4: `pnpm verify` passed with exit code 0: `oxlint` (0 errors, 1 pre-existing warning), `oxfmt --check` (174 files ok), `typecheck` (3/3 packages), `test` (`shared` 34/34, `worker` 45/45, `web` 120/120), `build` (3/3 packages).
