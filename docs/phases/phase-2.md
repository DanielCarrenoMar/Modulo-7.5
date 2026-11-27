# Fase 2 — Offline (Dexie + PWA), Buscador Global, Archivos No Enlazados, Diff de Tareas y Paletas Locales

## Objetivo

Convertir **Módulo 7** en una PWA _local-first_ instalable con acceso offline a materiales, detección de archivos ocultos fuera de módulos, historial de cambios en tareas, búsqueda global instantánea sin conexión y personalización visual mediante paletas de colores predefinidas y personalizadas guardadas exclusivamente en el dispositivo.

## Requisitos Funcionales

1. **PWA instalable y Service Worker (`vite-plugin-pwa`):**
   - Manifest con nombre **Módulo 7**, iconos propios y estrategia de caché de app shell.
   - Indicador claro de estado online/offline y última sincronización.
2. **Persistencia Local (`Dexie.js` / IndexedDB):**
   - Almacena cursos, módulos, ítems, páginas, anuncios, tareas, personas y archivos descargados (`Blob`).
   - **Descarga automática por defecto en cursos favoritos:** al sincronizar, todos los cursos marcados como favoritos descargan automáticamente su contenido y todos los archivos cuyo peso no supere el límite configurado (**10 MB** por defecto).
   - **Archivos por encima del límite:** los archivos que superen el umbral configurado no se descargan automáticamente y muestran un botón explícito de **"Descargar"** para bajarlos bajo demanda.
   - **Límite configurable en Preferencias (Ajustes):** el estudiante puede modificar el tamaño máximo de descarga automática (por defecto `10 MB`), guardado localmente en `localStorage`.
   - Visor integrado de PDFs (`pdfjs-dist`) e imágenes; botón "Abrir / Compartir" nativo para `.docx`, `.pptx`, `.xlsx`, `.zip`.
   - **Gestor de almacenamiento** en Ajustes: muestra espacio usado por materia, maneja `QuotaExceededError` y permite borrar descargas por curso o totales.
3. **Archivos no enlazados (_"Otros archivos del curso"_):**
   - Cruza `/api/v1/courses/:id/modules` con `/api/v1/courses/:id/files`.
   - Agrupa en _"Otros archivos del curso"_ los documentos no referenciados en módulos.
   - **Degradación elegante ante `403 Forbidden`**: oculta la sección con un aviso discreto sin interrumpir la navegación.
4. **Detector de cambios en tareas (Diff local):**
   - Al sincronizar, compara cada tarea contra la copia previa en IndexedDB (`updated_at`).
   - Registra cambios específicos en fecha límite (`due_at`), puntaje (`points_possible`) o instrucciones (`description`) y los publica en el **Feed de Novedades**.
5. **Buscador Global Offline (`MiniSearch`):**
   - Busca en tiempo real (y sin internet) sobre archivos (enlazados y no enlazados), evaluaciones, tareas, personas, módulos y páginas en todos los cursos favoritos.
6. **Paletas de Colores y Editor de Paletas Locales:**
   - Mantiene el modo **Claro / Oscuro / Sistema** por defecto como base institucional.
   - Incorpora una lista de **paletas de colores predefinidas** aplicables inmediatamente desde Ajustes sobre los tokens semánticos CSS (`--surface-*`, `--text-*`, `--brand-*`, `--danger-*`).
   - Permite **crear, modificar, duplicar y eliminar paletas propias** directamente en el dispositivo (editando los tokens principales con vista previa en tiempo real y derivación automática de tintes/hover/bordes).
   - **Persistencia 100% local:** la paleta activa y las paletas personalizadas se almacenan únicamente en el navegador (`localStorage` / IndexedDB) y **nunca se envían ni se guardan en ningún servidor**.
   - Permite restablecer en cualquier momento a las paletas Claro/Oscuro por defecto.

## Criterio de Aceptación (TDD)

- Todos los tests aprobados de Fases 1 y 2 pasan en verde usando `fake-indexeddb` y fixtures locales (incluyendo descarga automática de cursos favoritos respetando el límite configurable de 10 MB por defecto, botón de descarga manual para archivos que lo superen, selección de paletas predefinidas, creación/edición/eliminación de paletas personalizadas, aplicación de tokens CSS, persistencia local tras recarga y ausencia total de llamadas de red para guardar paletas).
- `pnpm verify` termina con código de salida `0`.
