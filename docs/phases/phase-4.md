# Fase 4 — Extracción de Evaluaciones con IA (BYOK Multiproveedor)

## Objetivo

Permitir al estudiante extraer cronogramas de evaluación (título, fecha y porcentaje) desde documentos del curso usando su propia API Key (BYOK) compatible con múltiples proveedores y exportarlos a su calendario.

## Requisitos Funcionales

1. **Configuración BYOK Multiproveedor (solo en dispositivo):**
   - Soporte para **Gemini**, **OpenRouter**, **OpenAI**, **Anthropic / Claude** y proveedores **OpenAI-compatible / OpenCode / Custom** (`baseUrl`, `model`, `apiKey`).
   - Almacenamiento local exclusivo; pass-through _stateless_ opcional `/ai/proxy` en el Worker para proveedores que bloquean CORS en navegador (cero persistencia, cero logging).
2. **Flujo en 4 pasos:**
   - **Paso 1 (Detección económica de candidatos):** Prioriza archivos por nombre (_plan de evaluación, cronograma, sílabo, programa_), texto de Syllabus/Páginas HTML y PDFs ya descargados (con detección local de fechas mediante `PDF.js` + regex). Permite escanear otros PDFs bajo demanda.
   - **Paso 2 (Selección explícita):** El estudiante marca únicamente los documentos que desea enviar a la IA para controlar el consumo de su API Key.
   - **Paso 3 (Extracción estructurada):** Respuesta validada en JSON con `{ title, date, weightPercent, notes? }[]`, tolerando errores de formato con mensajes claros.
   - **Paso 4 (Revisión y exportación):** Vista previa editable para corregir fechas/porcentajes, guardar en el calendario interno y exportar a Google Calendar, Apple Calendar o `.ics`.

## Criterio de Aceptación (TDD)

- Tests de detección de candidatos con fechas, adaptadores de proveedores BYOK, validación de salida estructurada, pass-through `/ai/proxy` sin fugas y flujo de edición/exportación.
- `pnpm verify` termina con código de salida `0`.
