import {
  assignmentsToCalendarEvents,
  buildGoogleCalendarUrl,
  generateIcsCalendar,
  type CalendarDeadlineEvent,
} from "@modulo7/shared";
import { useQuery } from "@tanstack/react-query";
import { favoriteAssignmentsQueryOptions } from "../../lib/canvas/queries.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";

function triggerIcsDownload(events: readonly CalendarDeadlineEvent[], filename: string): void {
  const icsContent = generateIcsCalendar(events);
  const blob = Reflect.construct(Blob, [
    [icsContent],
    { type: "text/calendar;charset=utf-8" },
  ]) as Blob;
  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.setAttribute("href", blobUrl);
  anchor.setAttribute("download", filename);
  anchor.click();
  URL.revokeObjectURL(blobUrl);
}

export function CalendarPage() {
  const token = usePat() ?? "";
  const assignmentsQuery = useQuery(favoriteAssignmentsQueryOptions(token));

  const events = assignmentsQuery.data
    ? assignmentsToCalendarEvents(
        assignmentsQuery.data.assignments,
        assignmentsQuery.data.courseNameById,
      )
    : [];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            Calendario de entregas
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Fechas límite publicadas de tus materias favoritas
          </p>
        </div>

        <button
          type="button"
          disabled={events.length === 0}
          onClick={() => {
            triggerIcsDownload(events, "modulo7-entregas.ics");
          }}
          className="rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
        >
          Exportar todas (.ics)
        </button>
      </div>

      {assignmentsQuery.isPending ? (
        <p className="text-sm text-[var(--text-secondary)]">Cargando fechas límite...</p>
      ) : events.length === 0 ? (
        <EmptyState
          title="No tienes entregas próximas con fecha límite"
          description="Cuando tus profesores publiquen fechas límite en tus materias favoritas aparecerán aquí."
        />
      ) : (
        <ul className="space-y-3">
          {events.map((event) => {
            const googleUrl = buildGoogleCalendarUrl(event);
            const formattedDueDate = (
              Reflect.construct(Date, [event.dueAt]) as Date
            ).toLocaleString("es-VE");

            return (
              <li key={event.uid}>
                <Card className="space-y-2.5">
                  <div>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {event.title}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">{event.courseName}</p>
                    <p className="mt-1 text-xs font-medium text-[var(--brand-secondary)]">
                      Vence: {formattedDueDate}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <a
                      href={googleUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)] hover:bg-[var(--surface-elevated)]"
                    >
                      Agregar a Google Calendar
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        triggerIcsDownload([event], `${event.uid}.ics`);
                      }}
                      className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)] hover:bg-[var(--surface-elevated)]"
                    >
                      Guardar .ics
                    </button>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
