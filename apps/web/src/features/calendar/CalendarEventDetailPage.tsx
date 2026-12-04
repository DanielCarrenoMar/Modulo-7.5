import {
  formatUtcMinus4DateInput,
  normalizeDateOnlyToUtcMinus4,
  type CalendarDeadlineEvent,
} from "@modulo7/shared";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useHeaderTitle } from "../../app/layout/AppShell.tsx";
import { Card } from "../../ui/Card.tsx";
import { EmptyState } from "../../ui/EmptyState.tsx";
import { useCalendarUndo } from "./CalendarUndoContext.tsx";
import { resolveCalendarAction } from "./calendarIntegrationStrategy.ts";
import { useCalendarEvents, type EditedCalendarEventFields } from "./useCalendarEvents.ts";

const INPUT_CLASS =
  "mt-1 w-full rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-2 text-sm text-[var(--text-primary)]";

const NEUTRAL_ACTION_BUTTON_CLASS =
  "inline-flex items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)]";

const DELETE_BUTTON_CLASS =
  "inline-flex items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:text-red-600";

interface CalendarEventDetailFormProps {
  event: CalendarDeadlineEvent;
  onCancel: () => void;
  onSave: (fields: EditedCalendarEventFields) => Promise<void>;
}

function CalendarEventDetailForm({ event, onCancel, onSave }: CalendarEventDetailFormProps) {
  const initialDateInput = formatUtcMinus4DateInput(event.dueAt);
  const [title, setTitle] = useState(event.title);
  const [weightInput, setWeightInput] = useState(
    typeof event.weightPercent === "number" ? String(event.weightPercent) : "",
  );
  const [description, setDescription] = useState(event.description ?? "");
  const [dateInput, setDateInput] = useState(initialDateInput);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError("El nombre del evento es obligatorio.");
      return;
    }

    const trimmedDate = dateInput.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate)) {
      setError("Selecciona una fecha válida.");
      return;
    }

    const trimmedWeight = weightInput.trim();
    let parsedWeight: number | null = null;
    if (trimmedWeight.length > 0) {
      const numericWeight = Number(trimmedWeight);
      if (!Number.isFinite(numericWeight) || numericWeight < 0 || numericWeight > 100) {
        setError("La ponderación debe ser un número entre 0 y 100.");
        return;
      }
      parsedWeight = numericWeight;
    }

    const trimmedDescription = description.trim();
    const nextDueAt =
      trimmedDate === initialDateInput ? event.dueAt : normalizeDateOnlyToUtcMinus4(trimmedDate);

    setError(null);
    setIsSaving(true);
    try {
      await onSave({
        title: trimmedTitle,
        weightPercent: parsedWeight,
        description: trimmedDescription.length > 0 ? trimmedDescription : null,
        dueAt: nextDueAt,
        dateInput: trimmedDate,
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Card className="space-y-4">
      <p className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
        {event.color ? (
          <span
            aria-hidden="true"
            className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: event.color }}
          />
        ) : null}
        <span>{event.courseName}</span>
      </p>

      <form onSubmit={(submitEvent) => void handleSubmit(submitEvent)} className="space-y-3">
        <label className="block text-xs font-medium text-[var(--text-secondary)]">
          Nombre
          <input
            type="text"
            value={title}
            onChange={(changeEvent) => {
              setTitle(changeEvent.target.value);
            }}
            className={INPUT_CLASS}
          />
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Fecha
            <input
              type="date"
              value={dateInput}
              onChange={(changeEvent) => {
                setDateInput(changeEvent.target.value);
              }}
              className={INPUT_CLASS}
            />
          </label>

          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Ponderación (%)
            <input
              type="number"
              min={0}
              max={100}
              step="any"
              placeholder="Ej. 20"
              value={weightInput}
              onChange={(changeEvent) => {
                setWeightInput(changeEvent.target.value);
              }}
              className={INPUT_CLASS}
            />
          </label>
        </div>

        <label className="block text-xs font-medium text-[var(--text-secondary)]">
          Descripción
          <textarea
            rows={6}
            value={description}
            onChange={(changeEvent) => {
              setDescription(changeEvent.target.value);
            }}
            placeholder="Agrega notas o detalles de la evaluación..."
            className={INPUT_CLASS}
          />
        </label>

        {error ? (
          <p role="alert" className="text-xs font-medium text-red-600">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSaving}
            className="inline-flex items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center justify-center rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
          >
            {isSaving ? "Guardando..." : "Guardar cambios"}
          </button>
        </div>
      </form>
    </Card>
  );
}

export function CalendarEventDetailPage() {
  const { eventUid = "" } = useParams<{ eventUid: string }>();
  const decodedUid = decodeURIComponent(eventUid);
  const navigate = useNavigate();
  const { events, strategy, isLoading, saveEventEdit } = useCalendarEvents();
  const { pendingDeletionUids, requestDeleteEvent } = useCalendarUndo();

  const event = events.find(
    (candidate) => candidate.uid === decodedUid && !pendingDeletionUids.has(candidate.uid),
  );

  useHeaderTitle(event?.title);

  if (isLoading) {
    return <p className="text-sm text-[var(--text-secondary)]">Cargando evento...</p>;
  }

  if (!event) {
    return (
      <div className="space-y-4">
        <EmptyState
          title="Evento no encontrado"
          description="Este evento ya no está disponible o fue eliminado."
        />
        <div className="flex justify-center">
          <Link
            to="/calendar"
            className="inline-flex items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)]"
          >
            Volver al calendario
          </Link>
        </div>
      </div>
    );
  }

  const calendarAction = resolveCalendarAction(event, strategy);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {calendarAction.kind === "link" ? (
          <a
            href={calendarAction.href}
            target={calendarAction.openInNewTab ? "_blank" : undefined}
            rel={calendarAction.openInNewTab ? "noopener noreferrer" : undefined}
            className={NEUTRAL_ACTION_BUTTON_CLASS}
          >
            Agregar al calendario
          </a>
        ) : (
          <button
            type="button"
            onClick={() => {
              void calendarAction.execute();
            }}
            className={NEUTRAL_ACTION_BUTTON_CLASS}
          >
            Agregar al calendario
          </button>
        )}

        <button
          type="button"
          aria-label={`Eliminar ${event.title}`}
          onClick={() => {
            requestDeleteEvent(event);
            void navigate("/calendar", { replace: true });
          }}
          className={DELETE_BUTTON_CLASS}
        >
          Eliminar
        </button>
      </div>

      <CalendarEventDetailForm
        key={event.uid}
        event={event}
        onCancel={() => {
          void navigate("/calendar");
        }}
        onSave={async (fields) => {
          await saveEventEdit(event, fields);
          void navigate("/calendar", { replace: true });
        }}
      />
    </section>
  );
}
