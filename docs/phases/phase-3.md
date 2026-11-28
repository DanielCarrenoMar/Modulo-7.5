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
4. **Feed `.ics` Suscribible (`webcal://`, Opt-in) y Gestión del Calendario:**
   - Opción configurable (desactivada por defecto) para sincronizar el calendario mediante el endpoint `GET /calendar/:feedToken.ics`, compatible con suscripción automática en Google Calendar y Apple Calendar.
   - Cuando está activa, sincroniza **todas las fechas** del calendario: tanto las entregas con fecha límite de Canvas (`due_at`) como las evaluaciones/fechas generadas localmente por el flujo de extracción con IA (Fase 4).
   - **Botón de eliminar en la sección Calendario:** cada evento o evaluación en la pestaña **Calendario** incluye un botón de eliminar que lo quita del calendario sincronizado (D1 / feed `.ics`) y deja de mostrarlo en la sección **Calendario**.
   - **Regla de antigüedad máxima (1 semana):** el calendario no muestra ni sincroniza en el feed `.ics` evaluaciones o entregas cuya fecha tenga más de **1 semana** de antigüedad.
   - **Mapper de colores para `.ics`:** mapea los colores de cada materia en Módulo 7 hacia la propiedad `COLOR` (RFC 7986) de cada evento en el `.ics` (compatible con la paleta de 24 colores predeterminados y hasta 200 colores personalizados de Google Calendar).
   - **Botón individual "Agregar al calendario" con `.ics` temporal:** el botón individual para agregar un evento al calendario predeterminado genera un `.ics` temporal en todas las plataformas (incluyendo Android) para poder especificar el `COLOR` del evento, en lugar de enlaces web sin soporte de color.
   - **Campo de porcentaje opcional (`weightPercent`):** el calendario soporta mostrar y sincronizar el porcentaje de la evaluación (no extraído de la API de Canvas/Módulo 7, sino poblado por la extracción con IA de la Fase 4).

## Criterio de Aceptación (TDD)

- Tests de cifrado/descifrado AES-256-GCM, detección idempotente de notas nuevas (sin duplicar alertas), conversión de `score_statistics`, recordatorios opt-in, feed `.ics` dinámico (opt-in, incluyendo fechas de Canvas y fechas generadas por el flujo de extracción cuando la sincronización esté activa), mapper de colores de Módulo 7 en `.ics`, botón individual con `.ics` temporal con color, visualización/sincronización de `weightPercent`, eliminación de eventos del calendario local y sincronizado, y exclusión de evaluaciones con más de 1 semana de antigüedad (tanto en UI como en sincronización).
- `pnpm verify` termina con código de salida `0`.
