---
name: app-update-notes
description: "Trigger: update notes, notas de actualizacion, app_updates, release notes, changelog. Draft and publish Módulo 7.5 app_updates in the canonical format."
license: Apache-2.0
metadata:
  author: "modulo7.5"
  version: "1.0"
---

## Activation Contract

Activate when the user asks to draft, format, query, or publish Módulo 7.5 update notes (`app_updates`), release notes, or version changelogs.

## Hard Rules

- Write all user-facing copy in Spanish, addressing the user in second person (`tú`: "puedes", "tu calendario").
- Format `title` as `Nueva actualización: {Tema 1}, {Tema 2} y {Tema N}` (concise topic list, no version string in the title).
- Structure `content_markdown` with `## {Emoji} {Sección}` headings (`✨ Nuevas funcionalidades`, `🔧 Mejoras en interfaz...`, `🔒 Seguridad`, `🐛 Correcciones` when applicable) separated by blank lines.
- Format every bullet as:
  `* **Nombre de la función o mejora:**` followed by a newline and 2-space-indented description (`  Descripción breve...`) in 1–2 plain-language sentences.
- Omit internal file paths, component names, commit hashes, and technical jargon.
- Ground every bullet in actual commits or code changes inspected in the repo; never invent features.
- Never insert or modify rows in `app_updates` (D1) without explicit user confirmation.

## Decision Gates

| Request                            | Action                                                                                                                                                    |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Draft only ("borrador", "redacta") | Return `title`, `content_markdown`, and suggested `published_at` without touching D1.                                                                     |
| Publish to preview/prod D1         | Confirm target (`modulo75-db-preview` and/or `modulo75-db`), then execute `INSERT INTO app_updates (title, content_markdown, published_at)` via Wrangler. |
| Inspect previous updates           | Query `SELECT id, title, content_markdown, published_at FROM app_updates ORDER BY published_at DESC, id DESC LIMIT 5;` via Wrangler.                      |

## Execution Steps

1. Read `assets/example-update.md` to match exact tone, punctuation, and Markdown indentation.
2. Inspect recent commits (`git log`) since the previous release/update to gather only real, user-visible changes.
3. Draft `title` and `content_markdown` following the Hard Rules.
4. If the user explicitly requested publishing to D1, run `pnpm --filter @modulo7/worker exec wrangler d1 execute ... --remote` against the confirmed database(s) with ISO-8601 UTC `published_at`.

## Output Contract

Return:

- `title`: formatted update title.
- `content_markdown`: formatted Markdown body inside a fenced block ready to copy or insert.
- If published to D1: target database name(s) and inserted row result.

## References

- [assets/example-update.md](assets/example-update.md) — canonical `app_updates` entry (`id = 1`) from production D1.
- `apps/worker/migrations/0003_app_updates.sql` — `app_updates` table schema.
