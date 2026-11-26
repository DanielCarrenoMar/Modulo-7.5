# Módulo 7

Aplicación Web Progresiva (PWA) móvil, rápida y _local-first_ para estudiantes que utilizan **Módulo 7** (`modulo7.ucab.edu.ve`, Canvas LMS).

## Arquitectura

Monorepo con `pnpm` workspaces desplegado 100% sobre **Cloudflare** (Pages + Workers + D1):

- `apps/web` — PWA en React 19 + React Compiler + Vite + Tailwind CSS v4 (modo claro y oscuro) + React Router + TanStack Query.
- `apps/worker` — Cloudflare Worker (Proxy CORS controlado, allowlist estricto y en fases posteriores Cron/Web Push/D1 y pass-through stateless de IA).
- `packages/shared` — Contratos de Canvas LMS, tipos de dominio, utilidades puras (base 20, paginación `Link`, diff de tareas, `.ics`) y fixtures deterministas para TDD.
- `docs/` — [architecture.md](./docs/architecture.md) y especificaciones por fase en `docs/phases/`.

## Comandos principales

```bash
pnpm install        # Instalar dependencias del monorepo
pnpm dev:worker     # Levantar Cloudflare Worker local (Wrangler)
pnpm dev:web        # Levantar PWA en modo desarrollo (Vite)
pnpm verify         # Gate completo TDD: lint + format + typecheck + test + build
```

## Flujo de desarrollo (TDD por fases)

1. Revisar especificación en `docs/phases/phase-N.md`.
2. Escribir los tests de comportamiento de la fase (**RED**) y validarlos antes de implementar.
3. Implementar la fase hasta que `pnpm verify` pase al 100% (**GREEN**) sin debilitar ni saltar tests aprobados.
