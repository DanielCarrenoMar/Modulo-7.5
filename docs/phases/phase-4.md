# Fase 4 — Extracción de Evaluaciones con IA (BYOK Multiproveedor)

## Objetivo

Permitir al estudiante extraer cronogramas de evaluación (título, fecha y porcentaje) desde documentos del curso usando su propia API Key (BYOK) compatible con múltiples proveedores, cargarlos en su calendario local y agregarlos directamente a su calendario predeterminado.

## Requisitos Funcionales

1. **Configuración BYOK Multiproveedor (solo en dispositivo):**
   - Soporte para **Gemini**, **OpenRouter**, **OpenAI**, **Anthropic / Claude** y proveedores **OpenAI-compatible / OpenCode / Custom** (`baseUrl`, `model`, `apiKey`).
   - Almacenamiento local exclusivo; pass-through _stateless_ opcional `/ai/proxy` en el Worker para proveedores que bloquean CORS en navegador (cero persistencia, cero logging).
2. **Flujo en 4 pasos:**
   - **Paso 1 (Detección económica de candidatos):** Prioriza archivos por nombre (_plan de evaluación, cronograma, sílabo, programa_), texto de Syllabus/Páginas HTML y PDFs ya descargados (con detección local de fechas mediante `PDF.js` + regex). Permite escanear otros PDFs bajo demanda.
   - **Paso 2 (Selección explícita):** El estudiante marca únicamente los documentos que desea enviar a la IA para controlar el consumo de su API Key.
   - **Paso 3 (Extracción estructurada):** Respuesta validada en JSON con `{ title, date, weightPercent, notes? }[]`, tolerando errores de formato con mensajes claros.
   - **Paso 4 (Revisión, carga en calendario local e integración con calendario predeterminado):** Vista previa editable para corregir fechas/porcentajes (`weightPercent`), guardar y cargar las fechas y porcentajes en almacenamiento local (`IndexedDB`) para que se muestren en la pestaña de **Calendario** junto con las entregas de Canvas, ofrecer la acción directa de **"Agregar al calendario"** mediante un `.ics` temporal con el color de la materia (sin exportación manual a `.ics`), y sincronizarlas automáticamente en el feed suscribible (Fase 3) si la opción de sincronización con el calendario está activa.

## Criterio de Aceptación (TDD)

- Tests de detección de candidatos con fechas, adaptadores de proveedores BYOK, validación de salida estructurada, pass-through `/ai/proxy` sin fugas y flujo de edición, carga en calendario local, acción directa al calendario predeterminado (sin exportación manual a `.ics`) y sincronización opcional con el feed de Fase 3.
- `pnpm verify` termina con código de salida `0`.
