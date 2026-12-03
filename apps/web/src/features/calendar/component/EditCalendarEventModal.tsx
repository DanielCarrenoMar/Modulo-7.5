import {
  formatUtcMinus4DateInput,
  normalizeDateOnlyToUtcMinus4,
  type CalendarDeadlineEvent,
} from "@modulo7/shared";
import { useState, type FormEvent } from "react";
import { Card } from "../../../ui/Card.tsx";

export interface EditedCalendarEventFields {
  title: string;
  weightPercent: number | null;
  description: string | null;
  dueAt: string;
  dateInput: string;
}

interface EditCalendarEventModalProps {
  event: CalendarDeadlineEvent;
  onCancel: () => void;
  onSave: (fields: EditedCalendarEventFields) => Promise<void> | void;
}

const INPUT_CLASS =
  "mt-1 w-full rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-2 text-sm text-[var(--text-primary)]";

export function EditCalendarEventModal({ event, onCancel, onSave }: EditCalendarEventModalProps) {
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
    <dialog
      open
      aria-modal="true"
      aria-labelledby="edit-calendar-event-title"
      className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
    >
      <Card className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto">
        <div className="space-y-1">
          <h2
            id="edit-calendar-event-title"
            className="text-base font-semibold text-[var(--text-primary)]"
          >
            Editar evento
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">{event.courseName}</p>
        </div>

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
    </dialog>
  );
}
