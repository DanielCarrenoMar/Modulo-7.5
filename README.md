<a>
    <img src="https://github.com/DanielCarrenoMar/Snake-XPR_UCAB/assets/144462396/d30c8055-4d82-4a05-b0f3-5f74c85ffb7f" alt="Logo" title="Logo" align="right" height="70" />
</a>

# ![React](https://img.shields.io/badge/React-%2320232a.svg?style=for-the-badge&logo=react&logoColor=%2361DAFB) Módulo 7

[![status: active](https://github.com/GIScience/badges/raw/master/status/active.svg)](https://github.com/GIScience/badges#active)
![Cloudflare](https://img.shields.io/badge/Cloudflare-F38020?style=flat&logo=cloudflare&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-Local--First-5A0FC8?style=flat)

Aplicación Web Progresiva (PWA) rápida y local-first para estudiantes de la [UCAB](https://www.ucab.edu.ve/). Consulta sin conexión, extrae evaluaciones con su fecha y porcentaje de los documentos usando IA, y recibe notificaciones cada vez que suben contenido o califican tu trabajo. No te volverás a olvidar de la entrega de alguna tarea o fecha de evaluación.

> 👀 [Pruébalo aquí](https://modulo-7-5-web.danielcm.workers.dev/)

## Características ⭐

- **Dashboard de materias y favoritos:** Muestra tus cursos favoritos sincronizados con Canvas y permite activar o desactivar favoritos desde _"Todas las materias"_.
- **Modo offline:** PWA instalable con almacenamiento en IndexedDB. Descarga automáticamente los contenidos y archivos de tus cursos favoritos.
- **Buscador global:** Búsqueda instantánea sobre archivos, evaluaciones, tareas, personas, módulos y páginas.
- **Calificaciones en base 20 y novedades:** Conversión automática a escala 0–20 con estadísticas de sección y detección local de cambios en tareas.
- **Calendario:** Próximas entregas con opción a agregar a tu calendario personal.
- **Notificaciones:** Alertas en segundo plano para calificaciones nuevas y recordatorios configurables de entrega.
- **Extracción de evaluaciones con IA:** Flujo en 4 pasos para detectar cronogramas y porcentajes desde documentos del curso usando tu propia API Key.
- **Entrega multiarchivo de tareas:** Selección múltiple de archivos para entregas en un solo lote, además de redirección directa a `modulo7.ucab.edu.ve` para exámenes supervisados y foros.
- **Integración con Google Drive y NotebookLM:** Guarda copias de tus archivos en Google Drive y crea cuadernos en NotebookLM directamente a partir de tus materias.
- **Temas y paletas locales:** Modo claro, oscuro o sistema junto con paletas predefinidas y editor de paletas personalizadas guardadas exclusivamente en tu dispositivo.
- **Seguridad:** Por defecto esta app no guarda ninguna información tuya ni tu token de acceso, aunque se puede activar para tener funciones como sincronización entre sesiones, notificaciones, etc.

## Cómo funciona

- **Privacidad por diseño:** El PAT es ingresado por cada estudiante y permanece en el dispositivo. Si activas notificaciones Push o el feed `.ics` suscribible (_opt-in_), el token se almacena cifrado con **AES-256-GCM** en Cloudflare D1 y se elimina si desactivas ambas funciones.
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
