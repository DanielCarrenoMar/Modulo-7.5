# Guía de Contribución — Módulo 7

¡Gracias por tu interés en contribuir a **Módulo 7**! Esta guía resume el flujo de trabajo, las convenciones y los requisitos de calidad para colaborar en el proyecto.

Antes de empezar, te recomendamos revisar:

- [README del proyecto](./README.md)
- [Arquitectura del proyecto](./docs/architecture.md)
- [Manual de diseño](./docs/design-manual.md)

---

## Estructura del monorepo

El proyecto usa `pnpm` workspaces con los siguientes paquetes principales:

```text
Modulo7.5/
├── apps/
│   ├── web/          # @modulo7/web — PWA (React 19, Vite, Tailwind CSS v4, TanStack Query, Dexie)
│   └── worker/       # @modulo7/worker — Cloudflare Worker (Proxy CORS, D1, Cron, Web Push, proxy IA)
├── packages/
│   └── shared/       # @modulo7/shared — Tipos Canvas, base 20, paginación Link, diff de tareas, .ics y fixtures
└── docs/             # Documentación técnica y manual de diseño
```

---

## Requisitos previos

- **Node.js** `>=22.0.0`
- **pnpm** (`12.x`, definido en `packageManager`)

---

## Configuración del entorno local

1. Haz un fork del repositorio (si eres colaborador externo) y clona tu copia:

   ```bash
   git clone https://github.com/DanielCarrenoMar/Modulo7.5.git
   cd Modulo7.5
   ```

2. Instala las dependencias del monorepo:

   ```bash
   pnpm install
   ```

3. Levanta los servicios en dos terminales separadas:

   ```bash
   # Terminal 1: Cloudflare Worker local (Wrangler)
   pnpm dev:worker

   # Terminal 2: PWA en modo desarrollo (Vite)
   pnpm dev:web
   ```

---

## Flujo de trabajo y ramas

- La rama de integración habitual es `dev` (y `main` para versiones estables). Crea tu rama partiendo de `dev` salvo indicación contraria:

  ```bash
  git checkout dev
  git pull origin dev
  git checkout -b feat/mi-cambio
  ```

- Mantén los Pull Requests enfocados en un solo objetivo (una funcionalidad, corrección o refactor concreto).

### Convención de commits

Seguimos **Conventional Commits** en formato `<tipo>(<scope>): <descripción breve>`:

- **Tipos habituales:** `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `style`
- **Scopes sugeridos:** `web`, `worker`, `shared`, `docs`, `repo`

Ejemplos:

```text
feat(web): add active deliverables tab to course detail
fix(worker): validate target url before proxying upload
docs: update architecture notes for offline sync
```

---

## Calidad, pruebas y estilo de código

El repositorio usa **Oxlint**, **Oxfmt**, **TypeScript** y **Vitest** (con Testing Library, MSW y `fake-indexeddb`).

### Formato y linting

Configurado en `.oxfmtrc.json` y `.oxlintrc.json` (comillas dobles, punto y coma, `printWidth: 100`, indentación de 2 espacios):

```bash
pnpm lint          # Ejecutar oxlint
pnpm format        # Formatear código con oxfmt
pnpm format:check  # Verificar formato sin modificar archivos
```

### Gate obligatorio antes de abrir un PR

Todo cambio debe pasar el gate completo del monorepo sin errores:

```bash
pnpm verify
```

Este comando ejecuta en secuencia:
`pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build`.

Si estás trabajando en un paquete específico, también puedes ejecutar sus scripts con `--filter`:

```bash
pnpm --filter @modulo7/web test
pnpm --filter @modulo7/worker test
pnpm --filter @modulo7/shared test
```

---

## Guías específicas por área

### Frontend (`apps/web`)

- Respeta los lineamientos visuales, tokens y accesibilidad descritos en [docs/design-manual.md](./docs/design-manual.md).
- Ten en cuenta el enfoque **local-first / offline**: las nuevas vistas o datos persistentes deben funcionar de forma coherente con IndexedDB (Dexie) y TanStack Query.
- Añade o actualiza pruebas unitarias/integración con Vitest + Testing Library + MSW cuando cambies flujos de UI o sincronización.

### Backend (`apps/worker`)

- Mantén el principio de **privacidad por diseño**: el PAT del estudiante no debe persistirse en servidor salvo en los flujos explícitos _opt-in_ (cifrado AES-256-GCM en D1).
- Cualquier endpoint nuevo o modificación al proxy debe respetar la allowlist de orígenes, validación anti-SSRF y política estricta de métodos HTTP.
- **Nunca** subas tokens, claves VAPID, credenciales de Cloudflare ni archivos `.dev.vars` al repositorio.

### Paquete compartido (`packages/shared`)

- Coloca aquí tipos de Canvas, utilidades puras y fixtures compartidas entre `web` y `worker`, acompañadas de sus tests unitarios.

---

## Reporte de bugs y sugerencias

Al abrir un _issue_, incluye en lo posible:

- Descripción clara del problema o mejora propuesta.
- Pasos para reproducirlo (si es un bug).
- Comportamiento esperado vs. comportamiento actual.
- Navegador / sistema operativo o entorno (`web` / `worker`).
