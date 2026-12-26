# AGENTS.md

## Security Headers / CSP (`apps/web`)

La `Content-Security-Policy` (y el resto de cabeceras de seguridad) de `apps/web` está definida en **dos archivos que deben mantenerse siempre sincronizados**:

1. `apps/web/worker.ts` (`SECURITY_HEADERS`) — aplicado a las respuestas servidas por el Cloudflare Worker (por ejemplo, rutas SPA / fallback a `/index.html`).
2. `apps/web/public/_headers` — aplicado directamente por Cloudflare Assets sobre los archivos estáticos (incluyendo `/index.html`).

Si solo se modifica uno de los dos, el navegador seguirá recibiendo/aplicando la política antigua en los recursos servidos por el otro.

### Notas importantes de CSP
- No hay `'unsafe-inline'` en `script-src`; cualquier script de arranque en `apps/web/index.html` debe ser un archivo externo del mismo origen (por ejemplo, `apps/web/public/theme-init.js`).
- **Google Picker** requiere `https://apis.google.com` y `https://www.gstatic.com` en `script-src`, además de `frame-src 'self' https://docs.google.com https://drive.google.com https://accounts.google.com`.
- Mantener `frame-ancestors 'none'`.

## Orden de features

Orden definido para presentar las funcionalidades (por ejemplo, en landing, onboarding o material de presentación):

1. **Sesión persistente hasta 30 días** — Mantiene tu sesión iniciada hasta 30 días sin revalidación.
2. **Modo offline (PWA instalable)** — Poder abrir materiales, guías y datos de las materias favoritas incluso sin internet o con mala conexión en el campus. *(Importante: explicar antes qué es una PWA.)*
3. **Contenido del curso y visor de archivos/PDF integrado** — Consultar módulos, guías, anuncios, syllabus y leer PDFs dentro de la app (con búsqueda rápida y acceso a Archivos recientes).
4. **Extracción automática de evaluaciones de los archivos de tus materias** — Detectar automáticamente fechas y porcentajes desde los planes de evaluación/PDFs para no cargarlos a mano en el calendario. *(No mencionar la IA, ya que es opcional.)*
5. **Privacidad por diseño y seguridad del token** — Control total sobre el token (local por defecto; cifrado con AES-256-GCM solo si se activan funciones en la nube).
6. **Horario semanal** — Importar el horario desde PDF, vincularlo con las materias, editar bloques personalizados y exportarlo como imagen.
7. **Personalización visual (temas, paletas y pestaña de inicio)** — Elegir modo claro/oscuro, paletas personalizadas locales y con qué pantalla abre la app.
8. **Entregas multiarchivo de tareas** — Revisar el estado de entregas/intentos y subir varios archivos de una vez (o saltar directo a Canvas para exámenes y foros).
9. **Buscador global instantáneo (offline)** — Encontrar en segundos cualquier archivo, tarea, módulo, evaluación o persona sin navegar materia por materia.
10. **Integración con Grader** — Muy útil para usuarios que ya usan la app Grader para llevar sus notas, sincronizando materias y porcentajes vía Drive.
11. **Integración con Google Drive** — Respaldar archivos de las materias en Drive.
12. **Integración con NotebookLM** — Crear cuadernos de estudio en NotebookLM en un paso.
13. **Integración con MCP local** — Funcionalidad avanzada orientada a power users que conectan sus documentos de estudio con agentes de IA locales.
