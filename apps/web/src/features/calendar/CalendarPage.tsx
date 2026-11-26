import {
  assignmentsToCalendarEvents,
  buildGoogleCalendarUrl,
  buildIcsDataUrl,
  generateIcsCalendar,
  type CalendarDeadlineEvent,
} from "@modulo7/shared";
import { useQuery } from "@tanstack/react-query";
import { favoriteAssignmentsQueryOptions } from "../../lib/canvas/queries.ts";
import { usePat } from "../../lib/storage/preferences.ts";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";

type CalendarPlatform = "android" | "ios" | "desktop";

function detectCalendarPlatform(): CalendarPlatform {
  if (typeof navigator === "undefined") {
    return "desktop";
  }

  const userAgent = navigator.userAgent ?? "";
  if (/android/i.test(userAgent)) {
    return "android";
  }

  if (
    /iPad|iPhone|iPod/i.test(userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  ) {
    return "ios";
  }

  return "desktop";
}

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

const ACTION_BUTTON_CLASS =
  "inline-flex items-center justify-center rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]";

export function CalendarPage() {
  const token = usePat() ?? "";
  const assignmentsQuery = useQuery(favoriteAssignmentsQueryOptions(token));
  const platform = detectCalendarPlatform();

  const events = assignmentsQuery.data
    ? assignmentsToCalendarEvents(
        assignmentsQuery.data.assignments,
        assignmentsQuery.data.courseNameById,
      )
    : [];

  return (
    <section className="space-y-4">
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

                  <div>
                    {platform === "android" ? (
                      <a
                        href={buildGoogleCalendarUrl(event)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={ACTION_BUTTON_CLASS}
                      >
                        Agregar al calendario
                      </a>
                    ) : platform === "ios" ? (
                      <a
                        href={buildIcsDataUrl([event], { dtStamp: event.dueAt })}
                        className={ACTION_BUTTON_CLASS}
                      >
                        Agregar al calendario
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          triggerIcsDownload([event], `${event.uid}.ics`);
                        }}
                        className={ACTION_BUTTON_CLASS}
                      >
                        Agregar al calendario
                      </button>
                    )}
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
