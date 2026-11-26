# Fase 3 — Notificaciones Push Inteligentes, Estadísticas en Base 20 y Feed `.ics` Suscribible

## Objetivo

Incorporar notificaciones Web Push en segundo plano mediante Cloudflare Workers + Cron Triggers + D1 para calificaciones nuevas (en base 20 con `score_statistics`), recordatorios opt-in de entrega y feed de calendario `.ics` suscribible.

## Requisitos Funcionales

1. **Infraestructura D1 y Cifrado de Token:**
   - Esquema D1: suscripciones Push, preferencias de recordatorios, token cifrado con **AES-256-GCM**, estado de últimas calificaciones notificadas y token opaco para feed `.ics`.
   - Si el usuario desactiva notificaciones y feed suscribible, su registro y token cifrado se eliminan de D1.
2. **Monitoreo de Calificaciones (`Cron Trigger`):**
   - Consulta entregas calificadas con `include[]=score_statistics`.
   - Convierte calificación personal y métricas de sección (`mean`, `min`, `max`, `lower_q`, `median`, `upper_q`) a escala 0–20.
   - Dispara notificación Web Push (VAPID) al detectarse nota nueva o actualizada y alimenta el **Feed de Novedades** general.
3. **Recordatorios de Entrega (Opt-in):**
   - Desactivados por defecto.
   - Configurables por ventana de anticipación (ej. 24h, 6h, 2h antes de `due_at`).
4. **Feed `.ics` Suscribible (`webcal://`):**
   - Endpoint `GET /calendar/:feedToken.ics` compatible con suscripción automática en Google Calendar y Apple Calendar.

## Criterio de Aceptación (TDD)

- Tests de cifrado/descifrado AES-256-GCM, detección idempotente de notas nuevas (sin duplicar alertas), conversión de `score_statistics`, recordatorios opt-in y feed `.ics` dinámico.
- `pnpm verify` termina con código de salida `0`.
