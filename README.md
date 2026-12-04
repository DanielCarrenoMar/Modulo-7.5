<a>
    <img src="https://github.com/DanielCarrenoMar/Snake-XPR_UCAB/assets/144462396/d30c8055-4d82-4a05-b0f3-5f74c85ffb7f" alt="Logo" title="Logo" align="right" height="70" />
</a>

# ![React](https://img.shields.io/badge/React-%2320232a.svg?style=for-the-badge&logo=react&logoColor=%2361DAFB) Módulo 7

[![status: active](https://github.com/GIScience/badges/raw/master/status/active.svg)](https://github.com/GIScience/badges#active)
![Cloudflare](https://img.shields.io/badge/Cloudflare-F38020?style=flat&logo=cloudflare&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-Local--First-5A0FC8?style=flat)

Aplicación Web Progresiva (PWA) móvil, rápida y _local-first_ para estudiantes que utilizan **Módulo 7** (`modulo7.ucab.edu.ve`, Canvas LMS) en la [UCAB](https://www.ucab.edu.ve/). Consulta tus materias, materiales, calificaciones en base 20 y calendario incluso sin conexión, manteniendo tu _Personal Access Token_ (PAT) bajo tu control.

> 👀 [Pruébalo aquí](https://modulo-7-5-web.danielcm.workers.dev/)

## Características ⭐

- **Dashboard de materias y favoritos:** Muestra tus cursos favoritos sincronizados con Canvas y permite activar o desactivar favoritos desde _"Todas las materias"_.
- **Modo offline (_local-first_):** PWA instalable con almacenamiento en IndexedDB (`Dexie.js`). Descarga automáticamente los contenidos y archivos de tus cursos favoritos hasta el límite configurable (10 MB por defecto).
- **Visor integrado y archivos ocultos:** Visor de PDFs (`PDF.js`) e imágenes dentro de la app, soporte para compartir archivos nativamente y detección de documentos no referenciados en módulos (_"Otros archivos del curso"_).
- **Buscador global offline:** Búsqueda instantánea sin internet sobre archivos, evaluaciones, tareas, personas, módulos y páginas mediante `MiniSearch`.
- **Calificaciones en base 20 y novedades:** Conversión automática a escala 0–20 con estadísticas de sección (`score_statistics`) y detección local de cambios en tareas (fecha límite, puntaje o instrucciones).
- **Calendario y feed `.ics`:** Próximas entregas, botón individual para agregar eventos con color de materia (RFC 7986) y feed `.ics` suscribible (`webcal://`, _opt-in_) compatible con Google Calendar y Apple Calendar.
- **Notificaciones Web Push (_opt-in_):** Alertas en segundo plano para calificaciones nuevas y recordatorios configurables de entrega mediante Cloudflare Cron Triggers y D1.
- **Extracción de evaluaciones con IA (BYOK):** Flujo en 4 pasos para detectar cronogramas y porcentajes desde documentos del curso usando tu propia API Key (Gemini, OpenRouter, OpenAI, Anthropic o proveedores compatibles con OpenAI).
- **Entrega multiarchivo de tareas:** Sube múltiples archivos en un solo lote para entregas `online_upload`, además de redirección directa a `modulo7.ucab.edu.ve` para exámenes supervisados y foros.
- **Temas y paletas locales:** Modo claro, oscuro o sistema junto con paletas predefinidas y editor de paletas personalizadas guardadas exclusivamente en tu dispositivo.

## Cómo funciona

- **Privacidad por diseño:** El PAT es ingresado por cada estudiante (sin token por defecto en producción) y permanece en el dispositivo. Si activas notificaciones Push o el feed `.ics` suscribible (_opt-in_), el token se almacena cifrado con **AES-256-GCM** en Cloudflare D1 y se elimina si desactivas ambas funciones.
- **Proxy CORS controlado:** Las peticiones hacia `modulo7.ucab.edu.ve` pasan por un Cloudflare Worker con allowlist estricta de orígenes, validación anti-SSRF en descargas/subidas y política de métodos restringida (lectura, favoritos y subida de entregas).
- **Monorepo (`pnpm` workspaces):**

```text
Modulo7.5/
├── apps/
│   ├── web/          # PWA React 19 + Vite + Tailwind CSS v4 + TanStack Query
│   └── worker/       # Cloudflare Worker (Proxy CORS, D1, Cron, Web Push, proxy IA stateless)
├── packages/
│   └── shared/       # Tipos Canvas, base 20, paginación Link, diff de tareas, .ics y fixtures
└── docs/             # Arquitectura y manual de diseño
```

## Tecnologías Utilizadas 💻

### Frontend (`apps/web`)

- React 19 + React Compiler
- TypeScript
- Vite + `vite-plugin-pwa`
- Tailwind CSS v4
- React Router v7
- TanStack Query v5
- Dexie.js (IndexedDB) + MiniSearch + PDF.js

### Backend (`apps/worker`)

- Cloudflare Workers (sin frameworks pesados)
- Cloudflare D1 + Cron Triggers + Web Push (VAPID)
- TypeScript

### Compartido y Calidad (`packages/shared`)

- TypeScript
- Vitest + Testing Library + MSW + `fake-indexeddb`
- Oxlint + Oxfmt

# Para desarrolladores

## Comandos principales

```bash
pnpm install        # Instalar dependencias del monorepo
pnpm dev:worker     # Levantar Cloudflare Worker local (Wrangler)
pnpm dev:web        # Levantar PWA en modo desarrollo (Vite)
pnpm verify         # Gate completo TDD: lint + format + typecheck + test + build
```

## Instrucciones para iniciar en local

### 1. Clonar el repositorio e instalar dependencias

```bash
git clone https://github.com/DanielCarrenoMar/Modulo7.5.git
cd Modulo7.5
pnpm install
```

> Requiere Node.js `>=22.0.0` y `pnpm`.

### 2. Levantar el Worker y la PWA

En una terminal, inicia el Worker local:

```bash
pnpm dev:worker
```

En otra terminal, inicia la aplicación web:

```bash
pnpm dev:web
```

### 3. Verificar calidad y tests

Ejecuta el gate completo (lint, formato, typecheck, tests y build):

```bash
pnpm verify
```

## Documentación 📖

- [Arquitectura del proyecto](./docs/architecture.md)
- [Manual de diseño](./docs/design-manual.md)
