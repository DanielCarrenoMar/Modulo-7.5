# Expanded Modules Sync

Branch: `feat/expanded-modules-sync`
Route: inline (parent writes inline following logbook; worker + web tests + independent verifier for D1 migration)

## Specs

- S1: "Convierte en un repositorio que consume el storage, e implementarlo bajo la arquitectura de local y remote repository para hacer que se sincronice con el servidor"
- S2: Worker persists per-user `global_state_json` in D1 (`users` table + migration `0006_global_state.sql`) and exposes authenticated `GET /global-state` and `PUT /global-state` endpoints.
- S3: Web defines `GlobalStateRepository` (`local` consuming `globalState.ts` storage and `remote` consuming worker `pushApi.ts` endpoints) and `globalStateService.ts` to sync with the server when server sync is enabled and online, with silent offline fallback.
- S4: `CourseDetailPage`, `AllCoursesPage`, `AppShell`, and `SettingsPage` use the repository/service so module expand/collapse, reconciliation, pruning, and server-sync enablement stay synchronized.

## Tasks

- [x] T1 (S1, S2) | route: inline | risk: item 1 (D1 schema migration) | commit: 0d2a247 — Worker D1 schema/migration, repository, `/courses/expanded-modules` endpoints, and worker tests
- [x] T2 (S1, S3, S4) | route: inline | risk: item 4 (async sync ordering) | commit: 8e08e41 — Web `ExpandedModulesRepository` (`local` + `remote`), `expandedModulesService`, `pushApi` client, UI/app wiring, and tests

## Log

- L1: "Convierte en un repositorio que consume el storage, e implementarlo bajo la arquitectura de local y remote repository para hacer que se sincronice con el servidor"
- L2: "El repositorio no es de expanden modules sino de globalstate"
