# Fase 2 — Offline (Dexie + PWA), Buscador Global, Archivos No Enlazados y Diff de Tareas

## Objetivo

Convertir **Módulo 7** en una PWA _local-first_ instalable con acceso offline a materiales, detección de archivos ocultos fuera de módulos, historial de cambios en tareas y búsqueda global instantánea sin conexión.

## Requisitos Funcionales

1. **PWA instalable y Service Worker (`vite-plugin-pwa`):**
   - Manifest con nombre **Módulo 7**, iconos propios y estrategia de caché de app shell.
   - Indicador claro de estado online/offline y última sincronización.
2. **Persistencia Local (`Dexie.js` / IndexedDB):**
   - Almacena cursos, módulos, ítems, páginas, anuncios, tareas y archivos descargados (`Blob`).
   - Descarga manual bajo demanda (archivo individual o curso completo).
   - Visor integrado de PDFs (`pdfjs-dist`) e imágenes; botón "Abrir / Compartir" nativo para `.docx`, `.pptx`, `.xlsx`, `.zip`.
   - **Gestor de almacenamiento** en Ajustes: muestra espacio usado por materia y permite borrar descargas por curso o totales.
3. **Archivos no enlazados (_"Otros archivos del curso"_):**
   - Cruza `/api/v1/courses/:id/modules` con `/api/v1/courses/:id/files`.
   - Agrupa en _"Otros archivos del curso"_ los documentos no referenciados en módulos.
   - **Degradación elegante ante `403 Forbidden`**: oculta la sección con un aviso discreto sin interrumpir la navegación.
4. **Detector de cambios en tareas (Diff local):**
   - Al sincronizar, compara cada tarea contra la copia previa en IndexedDB (`updated_at`).
   - Registra cambios específicos en fecha límite (`due_at`), puntaje (`points_possible`) o instrucciones (`description`) y los publica en el **Feed de Novedades**.
5. **Buscador Global Offline (`MiniSearch`):**
   - Busca en tiempo real (y sin internet) sobre archivos (enlazados y no enlazados), módulos, páginas y tareas en todos los cursos favoritos.

## Criterio de Aceptación (TDD)

- Todos los tests aprobados de Fases 1 y 2 pasan en verde usando `fake-indexeddb` y fixtures locales.
- `pnpm verify` termina con código de salida `0`.
