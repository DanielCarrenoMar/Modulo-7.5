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
