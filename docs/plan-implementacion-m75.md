# Plan de Implementación — Módulo 7.5 (Backlog Microsoft To Do)

> Fuente: lista compartida **Ideas Modulo75** (57 tareas totales al 2026-12-23).
> Alcance de este plan: **13 tareas activas** organizadas por fases (Quick wins → Core → Avanzado).
> Hay **8 tareas excluidas explícitamente** por decisión de alcance (ver sección final).

---

## 1. Contexto y base ya completada

Antes de iniciar estas fases, la base de **Horario** ya está implementada (completada en To Do y presente en `apps/web/src/features/schedule/`):

- Esquema local en IndexedDB/Dexie para bloques del PDF (`scheduleRepository.ts`).
- Parser local de PDF con PDF.js (`pdfScheduleExtractor.ts`).
- Cruce automático de cursos Canvas por NRC con fallback por similitud de nombre (`scheduleService.ts`).
- Flujo de importación y reemplazo del PDF (`SchedulePdfImportPanel.tsx`, `ScheduleSettingsPage.tsx`).
- Vista semanal y resaltado de clase actual (`SchedulePage.tsx`, `WeeklyScheduleGrid.tsx`).
- Sync remoto (`scheduleSync.ts`, `remoteScheduleRepository.ts`, `apps/worker/src/routes/schedule.ts`).

---

## 2. Decisiones de arquitectura acordadas

| Tema | Decisión |
| --- | --- |
| **Alcance** | Todas las tareas activas excepto las 8 explícitamente ignoradas. |
| **Sugerencias → GitHub Issues** | Creación vía **API/proxy en el backend** (`apps/worker`) para que el usuario no salga de la app. |
| **Sistema unificado de carga externa** | Un solo flujo de carga que muestra los formatos permitidos, **autodetecta** el tipo de archivo subido, presenta un **gráfico/resumen simplificado** de la información disponible por materia activa y **sugiere qué documento** rellena los datos faltantes. |
| **Cálculo de Faltas / Inasistencias** | **Tope fijo del 25%** sobre un semestre de 15 semanas (sin configuración extra). |
| **Extracción de home de cursos y ejercicios en PDF** | **Heurísticas/regex 100% locales en el cliente** (sin costo de API). En PDF: nueva herramienta en la barra superior con **icono de cámara** que resalta los ejercicios detectados con **líneas punteadas** y, al hacer clic en uno, **copia la imagen recortada al portapapeles**. |
| **Selección múltiple en módulos** | Experiencia tipo **Google Drive**: mantener/activar modo selección, ver páginas (o `—`) y peso en MB por ítem, barra superior con totales (cantidad, páginas, MB), compartir por chat (m75 o general) y cargar a Notebook. |
| **Personalización de Horario** | Debe permitir llegar a 3 estilos visuales (claro pastel redondeado, oscuro *outline* recto, oscuro temático con relleno sólido y decoraciones vectoriales), crear **bloques libres sin materia**, mantener el formato actual de los bloques con toggles de parámetros (título obligatorio; en vista compacta solo se puede desactivar salón), usar siempre el **color real de la materia en m7** y **sin carga de imágenes** para sincronizar todo en el servidor. |

---

## 3. Fases de implementación

### Fase 1 — Quick Wins de UI y Configuración

Objetivo: cambios pequeños y aislados que mejoran la usabilidad diaria sin introducir nuevos modelos de datos complejos.

#### 1.1 Mover botón de exportar a Notebook al menú de 3 puntos
- **Archivos clave:**
  - `apps/web/src/features/courses/CourseDetailPage.tsx`
  - `apps/web/src/features/courses/component/NotebookExportModal.tsx`
- **Trabajo:**
  - Retirar el botón visible directo de exportar a Notebook en la cabecera/toolbar del curso.
  - Añadir la acción en el menú de 3 puntos del curso manteniendo el mismo flujo y modal (`NotebookExportModal`).
  - Actualizar pruebas en `apps/web/src/features/courses/exportToNotebook.test.tsx`.
- **Criterio de aceptación:** la acción solo aparece en el menú de 3 puntos y abre el modal de exportación correctamente en móvil y escritorio.

#### 1.2 Spinner animado y texto de origen en búsqueda general
- **Archivos clave:**
  - `apps/web/src/features/search/SearchPage.tsx`
  - `apps/web/src/features/search/searchService.ts`
  - `apps/web/src/features/search/offlineSearch.ts`
- **Trabajo:**
  - Emitir/trackear el estado de progreso por fuente (p. ej. materias, archivos locales, personas, módulos/Canvas) mientras corre la búsqueda.
  - Mostrar un spinner animado junto a un texto dinámico indicando dónde se está buscando en ese momento.
  - Actualizar `apps/web/src/features/search/offlineSearch.test.tsx`.
- **Criterio de aceptación:** al buscar, el usuario ve feedback animado inmediato y el nombre de la fuente activa hasta que finaliza la búsqueda.

#### 1.3 Opción en Configuración para elegir la pestaña inicial
- **Archivos clave:**
  - `apps/web/src/features/settings/settingsService.ts`
  - `apps/web/src/features/settings/SettingsPage.tsx` (o `apps/web/src/features/settings/appearance/AppearanceSettingsPage.tsx`)
  - Router/entrada principal en `apps/web/src/app/`
- **Trabajo:**
  - Agregar preferencia persistida localmente (p. ej. `defaultStartTab`: Materias, Calendario, Horario, Chat, etc., con el valor actual como default).
  - Añadir el selector en Configuración.
  - Redirigir a la pestaña elegida únicamente al abrir la raíz de la app (respetando deep links y rutas explícitas).
- **Criterio de aceptación:** al recargar la app en la raíz, se abre directamente la pestaña configurada.

#### 1.4 Agregar el NRC a los bloques y filas de materias
- **Archivos clave:**
  - `apps/web/src/features/courses/component/CourseBlockCard.tsx`
  - `apps/web/src/features/courses/component/CourseListRow.tsx`
  - `apps/web/src/features/courses/component/AllCoursesList.tsx`
  - `apps/web/src/features/schedule/scheduleService.ts`
- **Trabajo:**
  - Reutilizar la extracción/resolución de NRC ya existente en `scheduleService.ts` (con fallback desde los bloques locales vinculados).
  - Mostrar el NRC de forma discreta y legible tanto en la vista de **bloques** como en la vista de **filas** de materias.
  - Si un curso no tiene NRC detectable, no mostrar etiqueta vacía.
- **Criterio de aceptación:** cursos con NRC muestran el identificador en ambas vistas sin romper el layout móvil.

---

### Fase 2 — Integraciones Core: Sugerencias GitHub, Faltas y Calendario

Objetivo: completar funcionalidades de alto valor conectadas con el backend actual y el horario local.

#### 2.1 Sugerencias en Configuración (crear issue en GitHub vía backend)
- **Archivos clave:**
  - `apps/worker/src/index.ts` (nueva ruta, p. ej. `apps/worker/src/routes/feedback.ts`)
  - `apps/worker/src/env.ts` (variables/secrets: token de GitHub con scope mínimo de `issues:write` y `owner/repo`)
  - `apps/web/src/features/settings/SettingsPage.tsx` o `apps/web/src/features/settings/about/AboutSettingsPage.tsx`
- **Trabajo:**
  - **Backend (`apps/worker`):** crear endpoint `POST /api/feedback` (o `/api/suggestions`) que valide título/descripción/tipo (bug, mejora, idea), aplique rate limiting básico y cree el issue vía GitHub REST API sin exponer el token al cliente. Devolver URL/número del issue creado.
  - **Frontend:** formulario compacto en Configuración para enviar sugerencias sin salir de la app, con opción de adjuntar metadatos técnicos básicos (versión de app, plataforma/UA) y confirmación con enlace al issue creado.
  - **Pruebas:** test unitario del handler en `apps/worker` (validación, error upstream, éxito) y test de UI del formulario.
- **Criterio de aceptación:** enviar una sugerencia crea un issue real en el repositorio configurado y muestra confirmación inmediata dentro de la app.

#### 2.2 Inasistencias / Faltas (contador +1 / -1 en IndexedDB)
- **Archivos clave:**
  - `apps/web/src/features/courses/CourseDetailPage.tsx` (menú de 3 puntos de cada materia)
  - Nuevo helper/repositorio de faltas (p. ej. `apps/web/src/features/courses/absencesRepository.ts` usando Dexie)
- **Trabajo:**
  - Agregar tabla/almacén en Dexie para `courseAbsences` (`courseId`, `count`, `updatedAt`).
  - Añadir la opción **"Faltas"** en el menú de 3 puntos de cada materia.
  - Al abrirla, mostrar modal/panel con el número de faltas en tamaño grande y botones `+1` y `-1` (sin bajar de `0`), con guardado local inmediato en IndexedDB.
- **Criterio de aceptación:** el contador persiste tras recargar la página y nunca toma valores negativos.

#### 2.3 Inasistencias: cálculo mensual y 15 semanas (tope fijo 25%)
- **Archivos clave:**
  - `apps/web/src/features/schedule/scheduleService.ts`
  - Modal/panel de Faltas (Fase 2.2)
- **Trabajo:**
  - A partir de los bloques semanales de la materia en el horario local (`classesPerWeek`):
    - Total mensual estimado (`classesPerWeek * 4`).
    - Total en semestre de 15 semanas (`classesPerWeek * 15`).
    - Tope fijo del **25%** (`Math.floor(total15Weeks * 0.25)` o mostrar tanto valor exacto/entero como porcentaje consumido).
  - Mostrar el porcentaje actual y el estado visual (normal / cerca del límite / excedido) junto al contador de Faltas.
  - Si la materia aún no tiene bloques en el horario local, mostrar un aviso claro invitando a cargar el horario.
- **Criterio de aceptación:** para una materia con `N` bloques semanales se muestran correctamente las clases/mes, clases en 15 semanas, el tope del 25% y el porcentaje actual.

#### 2.4 Calendario: mostrar hora, salón, NRC, materia y profesor desde el horario
- **Archivos clave:**
  - `apps/web/src/features/calendar/calendarService.ts`
  - `apps/web/src/features/calendar/CalendarPage.tsx`
  - `apps/web/src/features/calendar/CalendarEventDetailPage.tsx`
  - `apps/web/src/features/calendar/component/SwipeableCalendarEventCard.tsx`
- **Trabajo:**
  - Cruzar la fecha del evento (día de la semana) y la materia (`courseId` / NRC) contra los bloques del horario local.
  - Cuando haya coincidencia, mostrar automáticamente: hora del bloque, salón, NRC, nombre de la materia y **nombre del profesor**.
  - Restricción explícita: **el nombre del profesor se muestra únicamente en el calendario** (no en Horario ni en tarjetas de Materias).
  - Si un evento no tiene coincidencia en el horario, degradar con elegancia manteniendo la información original.
- **Criterio de aceptación:** los eventos de una materia en un día con clase muestran hora, salón, NRC, materia y profesor sin modificar otras vistas.

---

### Fase 3 — Selección múltiple en módulos (estilo Google Drive)

Objetivo: permitir operaciones por lotes sobre archivos de un curso desde la vista de módulos.

#### 3.1 Modo selección con totales y acciones por lote
- **Archivos clave:**
  - `apps/web/src/features/courses/CourseDetailPage.tsx`
  - `apps/web/src/features/courses/component/ModuleGroupCard.tsx`
  - `apps/web/src/features/courses/component/ModuleItemRow.tsx`
  - `apps/web/src/features/courses/component/NotebookExportModal.tsx`
  - Integración con `apps/web/src/features/chat/`
- **Trabajo:**
  - Activar modo selección mediante **mantener pulsado** (long-press en móvil) o checkbox/acción en escritorio, con selección visual clara tipo Google Drive.
  - Al entrar en modo selección:
    - Mostrar en cada ítem la **cantidad de páginas** (si es PDF y está disponible/cacheados; si no, `—`) y su **peso en MB**.
    - Mostrar una barra superior fija con: cantidad seleccionada, **total de MB** y **total de páginas** (sumando los conocidos).
    - Botón para cancelar/limpiar selección.
  - Acciones sobre la selección actual:
    - **Compartir por chat** (selector entre chat de m75 / chat del curso o general).
    - **Cargar a Notebook** (reutilizando `NotebookExportModal` adaptado a múltiples archivos).
  - Reutilizar metadatos de caché/Dexie en `apps/web/src/features/files/filesService.ts` cuando existan.
- **Criterio de aceptación:** seleccionar múltiples archivos actualiza correctamente el conteo, total de MB y páginas (`—` si no aplica/no está disponible), y permite enviarlos al chat o a Notebook.

---

### Fase 4 — Carga unificada de fuentes externas y extracción automática

Objetivo: centralizar toda importación de documentos académicos y complementar datos faltantes desde la página de inicio de los cursos.

#### 4.1 Sistema unificado de carga de archivos externos
- **Archivos clave:**
  - `apps/web/src/features/schedule/component/SchedulePdfImportPanel.tsx` (evolucionar o envolver)
  - `apps/web/src/features/settings/schedule/ScheduleSettingsPage.tsx`
  - `apps/web/src/features/schedule/scheduleRepository.ts`
  - Nuevo detector/orquestador (p. ej. `apps/web/src/features/schedule/externalDataImporter.ts`)
- **Trabajo:**
  - **Un solo flujo de carga** (accesible desde Configuración y estados vacíos de Horario):
    - Mostrar claramente qué **tipos de archivo están permitidos** (horario general, horario oficial del estudiante, malla curricular, etc.).
    - Al subir un archivo, **autodetectar** qué tipo de documento es (por encabezados, estructura y patrones de texto) antes de confirmar la importación.
    - Mostrar vista previa de lo detectado y persistir normalizado en Dexie sin duplicar registros.
  - **Panel/gráfico de cobertura de datos:**
    - Para las **materias activas** del estudiante, mostrar de forma simplificada y visual (gráfico/barras de cobertura) qué información ya está disponible (p. ej. NRC, horario/días, salón, profesor, créditos/malla).
    - **Sugerir dinámicamente qué documento** debería subir el usuario para rellenar los campos faltantes.
- **Criterio de aceptación:** el usuario sube cualquier archivo soportado desde un único lugar, ve qué tipo se detectó, visualiza el estado/gráfico de cobertura de sus materias activas y recibe sugerencias concretas de qué archivo le falta.

#### 4.2 Extractor automático desde la página de inicio de los cursos (heurísticas locales)
- **Archivos clave:**
  - `apps/web/src/features/courses/CoursePageView.tsx` / `coursesService.ts`
  - Nuevo parser local (p. ej. `apps/web/src/features/courses/courseHomeExtractor.ts`)
- **Trabajo:**
  - Analizar localmente el HTML/texto sanitizado de la página de inicio (`front_page`) de cada curso mediante **regex y heurísticas** (sin llamadas a LLM/API).
  - Detectar campos útiles como: salón/aula, días y bloques de horario, NRC, sección y correo/enlaces relevantes.
  - Guardar los hallazgos en Dexie con origen explícito (`source: 'course_home'`) para no sobrescribir datos de mayor prioridad provenientes del horario oficial PDF.
  - Integrar esos datos en el **gráfico de cobertura** de la Fase 4.1.
- **Criterio de aceptación:** si un curso incluye salón/horario en su página de inicio, la app lo detecta localmente sin costo de API y lo refleja como dato disponible (respetando la prioridad del PDF oficial).

---

### Fase 5 — Detección y captura de ejercicios en PDF

Objetivo: facilitar el estudio permitiendo capturar ejercicios como imagen directamente desde el visor de PDF con un solo clic.

#### 5.1 Herramienta de cámara, recuadros punteados y copia de imagen al portapapeles
- **Archivos clave:**
  - `apps/web/src/features/files/component/DocumentFileViewer.tsx`
  - `apps/web/src/features/files/FileViewerPage.tsx`
  - Nuevo helper (p. ej. `apps/web/src/features/files/pdfExerciseDetector.ts`)
- **Trabajo:**
  - Agregar una **nueva herramienta en la barra superior del visor de PDF con icono de cámara** (toggle de modo captura de ejercicios), visible **únicamente si el navegador soporta copiar imágenes al portapapeles** (`navigator.clipboard?.write` y `ClipboardItem`; si no lo soporta, la herramienta no se muestra).
  - Usar el texto y coordenadas (`textContent` / bounding boxes) que ya expone **PDF.js** para detectar patrones de ejercicios/bloques con regex/heurísticas 100% locales (p. ej. `Ejercicio 1`, `Problema 2.`, `1)`, `a)`, rangos entre encabezados).
  - Al activar la herramienta de cámara, resaltar los bloques detectados en la página visible con **recuadros de líneas punteadas** (`border-dashed`).
  - Al hacer clic en un recuadro resaltado, **recortar esa región del canvas renderizado por PDF.js** (a resolución nítida) y **copiar la imagen PNG al portapapeles** mediante `navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])`, mostrando confirmación visual breve (toast/feedback).
  - Añadir pruebas unitarias para el detector de regiones (`pdfExerciseDetector.test.ts`).
- **Criterio de aceptación:** en navegadores compatibles, al pulsar el icono de cámara en la barra superior del visor, los ejercicios detectados se marcan con líneas punteadas y al hacer clic en cualquiera se copia su imagen recortada al portapapeles; en navegadores sin soporte para copiar imágenes, la herramienta permanece oculta.

---

### Fase 6 — Personalización visual del Horario y bloques libres sincronizados

Objetivo: permitir personalizar el aspecto del Horario hasta alcanzar los estilos de referencia (claro pastel redondeado, oscuro minimalista *outline* recto, oscuro temático con relleno sólido y decoraciones vectoriales), crear bloques libres no vinculados a ninguna materia y sincronizar todo con el servidor.

#### 6.1 Bloques personalizados sin materia vinculada
- **Archivos clave:**
  - `packages/shared/` (tipos compartidos para bloques personalizados / `CustomScheduleBlock` o extensión del bloque con `courseId?: null`)
  - `apps/web/src/features/schedule/scheduleRepository.ts`
  - `apps/web/src/features/schedule/SchedulePage.tsx`
  - `apps/web/src/features/schedule/component/WeeklyScheduleGrid.tsx`
- **Trabajo:**
  - Permitir crear, editar y eliminar **bloques libres** que no dependan de ninguna materia de Canvas (p. ej. *Tutorías*, *Laboratorio*, *Estudio*).
  - Campos del bloque libre: título (obligatorio), día de la semana, hora inicio/fin, salón (opcional), texto/nota secundaria opcional (p. ej. profesor o detalle) y color propio (o gris/neutro por defecto).
  - En `WeeklyScheduleGrid.tsx`, renderizarlos junto con los bloques de materias; al hacer clic en un bloque libre abrir su editor/detalle en lugar de navegar a `/courses/:courseId`.
- **Criterio de aceptación:** un usuario puede añadir y editar bloques libres en cualquier franja horaria y verlos integrados en la grilla semanal sin estar vinculados a un curso.

#### 6.2 Personalización visual de la grilla, fuentes y decoraciones (sin imágenes)
- **Archivos clave:**
  - `apps/web/src/features/schedule/component/WeeklyScheduleGrid.tsx`
  - `apps/web/src/features/schedule/SchedulePage.tsx`
  - Nuevo panel/modal de personalización (p. ej. `apps/web/src/features/schedule/component/ScheduleCustomizationModal.tsx`)
  - `apps/web/src/features/courses/` (fuente de color real de cada materia en m7)
- **Trabajo:**
  - **Restricción de color:** el color de cualquier bloque vinculado a una materia **siempre es el color real de la materia en m7** (no se permite sobreescribir el color por materia desde la personalización del horario). El estilo visual adapta ese mismo color según la variante elegida.
  - **Estilos de bloque:**
    - *Pastel suave* (fondo translúcido/suave + borde fino del color de la materia).
    - *Outline* (fondo transparente/oscuro + borde grueso del color de la materia + título coloreado).
    - *Sólido* (relleno sólido/semisólido del color de la materia con texto de alto contraste).
  - **Geometría y grilla:**
    - Radio de esquinas de bloques (recto `0px` vs redondeado).
    - Tema/fondo del lienzo (claro, oscuro sólido, oscuro temático con paleta predefinida) y estilo de líneas de grilla.
    - Encabezado opcional estilo título `HORARIO` grande con tipografía destacada.
  - **Tipografía y stickers/decoraciones:**
    - Selector de fuentes predefinidas (sans limpia, geométrica/tracking amplio, display/outline para el encabezado).
    - Catálogo de **stickers/decoraciones vectoriales (SVG/CSS) predefinidos** (p. ej. estrellas, destellos, puntos) referenciados únicamente por ID/preset.
    - **No se permite subir imágenes** (todo debe ser JSON ligero y 100% serializable).
- **Criterio de aceptación:** combinando presets o controles se pueden reproducir los estilos claro pastel redondeado, oscuro *outline* recto y oscuro temático con estrellas, siempre respetando el color real de cada materia en m7.

#### 6.3 Control de visibilidad de parámetros por bloque (respetando formato actual)
- **Archivos clave:**
  - `apps/web/src/features/schedule/component/WeeklyScheduleGrid.tsx`
- **Trabajo:**
  - Conservar exactamente el **formato actual** de contenido en `WeeklyScheduleGrid.tsx` (título, `( salón )`, profesor y NRC).
  - Agregar switches de personalización únicamente para mostrar/ocultar los parámetros que **ya existen** hoy en el bloque:
    - **Título de la materia:** siempre activo (**no se puede desactivar**).
    - **Vista normal (`!isCompactBlock`):** toggles independientes para `salón`, `profesor` y `NRC`.
    - **Vista simplificada (`isCompactBlock`, cuando no hay espacio):** mantiene exactamente lo que muestra hoy, con la única opción de **desactivar el salón** (el título permanece obligatorio).
- **Criterio de aceptación:** al desactivar parámetros en configuración, los bloques actualizan inmediatamente su contenido sin alterar su maquetación base, nunca ocultan el título y en modo compacto solo permiten alternar el salón.

#### 6.4 Sincronización de personalización y bloques libres en el servidor
- **Archivos clave:**
  - `apps/web/src/features/schedule/scheduleRepository.ts`
  - `apps/web/src/features/schedule/remoteScheduleRepository.ts`
  - `apps/web/src/features/schedule/scheduleSync.ts`
  - `apps/worker/src/routes/schedule.ts`
  - `apps/worker/src/db/schema.sql` y `apps/worker/src/db/repositories.ts`
- **Trabajo:**
  - Extender el payload sincronizado de horario para incluir:
    1. `customization` (JSON con tema, estilo de bloque, bordes, fuente, preset/IDs de stickers vectoriales y toggles de visibilidad de parámetros).
    2. `customBlocks` (bloques libres creados por el usuario).
  - Validar el esquema JSON en `apps/worker` (rechazando blobs/imágenes o payloads excesivos) y persistirlo en D1 junto al horario del usuario.
  - Actualizar pruebas en `apps/web/src/features/schedule/scheduleSync.test.ts` y `apps/worker/src/routes/schedule.test.ts`.
- **Criterio de aceptación:** crear un bloque libre o cambiar la personalización en un dispositivo se sincroniza con el servidor y se refleja igual al abrir la cuenta en otro dispositivo.

---

## 4. Riesgos y consideraciones técnicas

- **Prioridad de fuentes de datos (Fase 4):** definir una jerarquía clara (p. ej. `horario oficial estudiante` > `horario general PDF` > `página de inicio del curso` > `malla curricular`) para que la extracción automática no pise datos más confiables.
- **PDFs escaneados / sin texto seleccionable:** tanto el importador unificado (Fase 4.1) como el detector de ejercicios (Fase 5.1) deben mostrar mensajes claros si el PDF es solo imagen.
- **Token de GitHub (Fase 2.1):** almacenar únicamente como secret en `apps/worker` con permisos mínimos (`issues:write`), y aplicar validación de tamaño y rate limit básico para evitar spam.
- **Conteo de páginas en módulos (Fase 3.1):** nunca descargar automáticamente PDFs pesados solo para contar páginas; usar metadatos en caché y mostrar `—` cuando no estén disponibles.
- **Sincronización de personalización de Horario (Fase 6):** al no permitir imágenes y usar solo IDs/tokens JSON (tema, estilo, fuente, stickers SVG predefinidos, visibilidad de campos y bloques libres), el payload se mantiene pequeño, versionable y fácil de validar en `apps/worker`.

---

## 5. Estrategia de verificación

- Por cada fase:
  - Ejecutar tests unitarios y de componente de las features tocadas (`vitest`).
  - Verificar en viewport móvil y escritorio (especialmente menú de 3 puntos, barra fija de selección en módulos y visor de PDF).
  - Comprobar que las rutas del worker pasen sus tests cuando se agregue el endpoint de feedback.

---

## 6. Tareas excluidas explícitamente de este plan

Por decisión de alcance, las siguientes 8 tareas de **Ideas Modulo75** quedan fuera de este documento:

1. Rediseñar la pestaña calendario para que se vea un calendario de verdad arriba.
2. Modo mapa de calor en calendario para ver semanas cargadas.
3. Cambiar el diseño de las filas en materias.
4. Cambiar la sección de favoritos.
5. Modificar los colores principales de la app.
6. Acomodar formulario de compartir eventos.
7. Notificaciones: agregar toggle global y selector de anticipación de salón (10 min por defecto).
8. Notificaciones: enviar aviso corto de salón antes de cada clase.
