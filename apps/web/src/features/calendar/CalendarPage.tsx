import {
  formatCalendarDaysRemaining,
  getCalendarDaysRemaining,
  groupCalendarEventsByWeek,
} from "@modulo7/shared";
import { Plus } from "@phosphor-icons/react";
import { useState, type FormEvent } from "react";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";
import { CalendarAiExtractorControl } from "../ai/CalendarAiExtractorControl.tsx";
import { useCalendarUndo } from "./CalendarUndoContext.tsx";
import { SwipeableCalendarEventCard } from "./component/SwipeableCalendarEventCard.tsx";
import { useCalendarEvents } from "./useCalendarEvents.ts";

export function CalendarPage() {
  const {
    events,
    nowMs,
    favoriteCourses,
    courseColorById,
    isLoading,
    createCustomEvent,
    invalidateCustomEvents,
  } = useCalendarEvents();
  const { pendingDeletionUids, requestDeleteEvent } = useCalendarUndo();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState("");
  const [weightInput, setWeightInput] = useState("");
  const [selectedCourseId, setSelectedCourseId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  function resetCreateForm(): void {
    setTitle("");
    setDescription("");
    setDate("");
    setWeightInput("");
    setSelectedCourseId("");
    setFormError(null);
  }

  async function handleCreateSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedDate = date.trim();
    if (!trimmedTitle) {
      setFormError("El título es obligatorio.");
      return;
    }
    if (!trimmedDate) {
      setFormError("La fecha es obligatoria.");
      return;
    }

    let weightPercent: number | null = null;
    if (weightInput.trim().length > 0) {
      const parsed = Number(weightInput.trim());
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
        setFormError("El porcentaje debe estar entre 0 y 100.");
        return;
      }
      weightPercent = parsed;
    }

    const parsedCourseId = selectedCourseId ? Number(selectedCourseId) : undefined;
    const matchedCourse =
      typeof parsedCourseId === "number"
        ? favoriteCourses.find((course) => course.id === parsedCourseId)
        : undefined;

    setFormError(null);
    setIsSaving(true);
    try {
      await createCustomEvent({
        title: trimmedTitle,
        date: trimmedDate,
        weightPercent,
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(matchedCourse ? { courseId: matchedCourse.id, courseName: matchedCourse.name } : {}),
      });
      resetCreateForm();
      setIsCreateOpen(false);
    } finally {
      setIsSaving(false);
    }
  }

  const visibleEvents = events.filter((event) => !pendingDeletionUids.has(event.uid));
  const weekGroups = groupCalendarEventsByWeek(visibleEvents, nowMs);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            resetCreateForm();
            setIsCreateOpen(true);
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--surface-hover)]"
        >
          <Plus aria-hidden="true" className="h-4 w-4" weight="bold" />
          Crear evento
        </button>
        <CalendarAiExtractorControl
          courses={favoriteCourses}
          courseColorById={courseColorById}
          onEvaluationsSaved={invalidateCustomEvents}
        />
      </div>

      {isCreateOpen ? (
        <dialog
          open
          aria-modal="true"
          aria-labelledby="create-custom-event-title"
          className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
        >
          <Card className="w-full max-w-md space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h2
                id="create-custom-event-title"
                className="text-lg font-bold text-[var(--text-primary)]"
              >
                Nuevo evento personalizado
              </h2>
              <button
                type="button"
                onClick={() => {
                  setIsCreateOpen(false);
                }}
                className="rounded-lg border border-[var(--surface-border)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Cerrar
              </button>
            </div>

            <form
              onSubmit={(submitEvent) => {
                void handleCreateSubmit(submitEvent);
              }}
              noValidate
              className="space-y-3"
            >
              <label className="block space-y-1 text-xs font-medium text-[var(--text-secondary)]">
                <span>Título</span>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                  }}
                  placeholder="Ej. Taller Presencial"
                  className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-input)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-[var(--text-secondary)]">
                <span>Descripción (opcional)</span>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                  }}
                  placeholder="Detalles del evento"
                  className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-input)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-xs font-medium text-[var(--text-secondary)]">
                  <span>Fecha</span>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => {
                      setDate(e.target.value);
                    }}
                    className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-input)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium text-[var(--text-secondary)]">
                  <span>Porcentaje (0–100, opcional)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    value={weightInput}
                    onChange={(e) => {
                      setWeightInput(e.target.value);
                    }}
                    placeholder="Ej. 20"
                    className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-input)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </label>
              </div>

              <label className="block space-y-1 text-xs font-medium text-[var(--text-secondary)]">
                <span>Materia asociada (opcional)</span>
                <select
                  value={selectedCourseId}
                  onChange={(e) => {
                    setSelectedCourseId(e.target.value);
                  }}
                  className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-input)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  <option value="">Sin materia asociada</option>
                  {favoriteCourses.map((course) => (
                    <option key={course.id} value={String(course.id)}>
                      {course.name}
                    </option>
                  ))}
                </select>
              </label>

              {formError ? <p className="text-xs font-medium text-rose-500">{formError}</p> : null}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsCreateOpen(false);
                  }}
                  className="rounded-xl border border-[var(--surface-border)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
                >
                  Guardar evento
                </button>
              </div>
            </form>
          </Card>
        </dialog>
      ) : null}

      {isLoading ? (
        <p className="text-sm text-[var(--text-secondary)]">Cargando fechas límite...</p>
      ) : visibleEvents.length === 0 ? (
        <EmptyState
          title="No tienes entregas próximas con fecha límite"
          description="Cuando tus profesores publiquen fechas límite en tus materias favoritas aparecerán aquí."
        />
      ) : (
        <div className="space-y-5">
          {weekGroups.map((group) => (
            <div key={group.key} className="space-y-3">
              <div className="flex items-center gap-3">
                <h2 className="shrink-0 text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                  {group.label}
                </h2>
                <div aria-hidden="true" className="h-px flex-1 bg-[var(--surface-border)]" />
              </div>

              <ul className="space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
                {group.events.map((event) => {
                  const formattedDueDate = (
                    Reflect.construct(Date, [event.dueAt]) as Date
                  ).toLocaleString("es-VE");
                  const daysRemaining = getCalendarDaysRemaining(event.dueAt, nowMs);
                  const daysRemainingLabel =
                    daysRemaining !== null ? formatCalendarDaysRemaining(daysRemaining) : null;

                  return (
                    <li key={event.uid} className="md:h-full">
                      <SwipeableCalendarEventCard
                        event={event}
                        formattedDueDate={formattedDueDate}
                        daysRemainingLabel={daysRemainingLabel}
                        onDelete={requestDeleteEvent}
                      />
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
