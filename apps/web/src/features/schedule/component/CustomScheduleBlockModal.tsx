import {
  containsDisallowedImageData,
  isValidScheduleHexColor,
  parseTimeToMinutes,
  SCHEDULE_DAY_LABELS,
  type CustomScheduleBlock,
  type ScheduleDayOfWeek,
} from "@modulo7/shared";
import { Plus, Trash, X } from "@phosphor-icons/react";
import { useRef, useState, type FormEvent } from "react";
import { BottomSheetDialog } from "../../../component/BottomSheetDialog.tsx";
import { Button } from "../../../component/Button.tsx";

const FREE_BLOCK_COLOR_SWATCHES = [
  { label: "Neutro", value: "" },
  { label: "Azul", value: "#3B82F6" },
  { label: "Cian", value: "#06B6D4" },
  { label: "Esmeralda", value: "#10B981" },
  { label: "Ámbar", value: "#F59E0B" },
  { label: "Rosa", value: "#EC4899" },
  { label: "Violeta", value: "#8B5CF6" },
  { label: "Rojo", value: "#EF4444" },
] as const;

const DAY_OPTIONS: readonly ScheduleDayOfWeek[] = [1, 2, 3, 4, 5, 6, 7];

export interface CustomScheduleBlockInitialSlot {
  dayOfWeek: ScheduleDayOfWeek;
  startTime: string;
  endTime: string;
}

export interface CustomScheduleBlockModalProps {
  isOpen: boolean;
  initialBlock: CustomScheduleBlock | null;
  initialSlot?: CustomScheduleBlockInitialSlot | null;
  isSaving?: boolean;
  onClose: () => void;
  onSave: (block: CustomScheduleBlock) => void;
  onDelete?: (blockId: string) => void;
}

function generateCustomBlockId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `custom-${crypto.randomUUID()}`;
  }
  return `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function CustomScheduleBlockModal({
  isOpen,
  initialBlock,
  initialSlot = null,
  isSaving = false,
  onClose,
  onSave,
  onDelete,
}: CustomScheduleBlockModalProps) {
  const [title, setTitle] = useState("");
  const [dayOfWeek, setDayOfWeek] = useState<ScheduleDayOfWeek>(1);
  const [startTime, setStartTime] = useState("14:00");
  const [endTime, setEndTime] = useState("15:30");
  const [room, setRoom] = useState("");
  const [secondaryText, setSecondaryText] = useState("");
  const [color, setColor] = useState("");
  const [error, setError] = useState<string | null>(null);
  const colorInputRef = useRef<HTMLInputElement | null>(null);

  const isCustomColorSelected =
    Boolean(color) &&
    !FREE_BLOCK_COLOR_SWATCHES.some(
      (swatch) => swatch.value.toLowerCase() === color.toLowerCase(),
    );

  const [prevOpenState, setPrevOpenState] = useState({ isOpen, initialBlock, initialSlot });
  if (
    prevOpenState.isOpen !== isOpen ||
    prevOpenState.initialBlock !== initialBlock ||
    prevOpenState.initialSlot !== initialSlot
  ) {
    setPrevOpenState({ isOpen, initialBlock, initialSlot });
    if (isOpen) {
      if (initialBlock) {
        setTitle(initialBlock.title);
        setDayOfWeek(initialBlock.dayOfWeek);
        setStartTime(initialBlock.startTime);
        setEndTime(initialBlock.endTime);
        setRoom(initialBlock.room ?? "");
        setSecondaryText(initialBlock.secondaryText ?? "");
        setColor(initialBlock.color ?? "");
      } else {
        setTitle("");
        setDayOfWeek(initialSlot?.dayOfWeek ?? 1);
        setStartTime(initialSlot?.startTime ?? "14:00");
        setEndTime(initialSlot?.endTime ?? "15:30");
        setRoom("");
        setSecondaryText("");
        setColor("");
      }
      setError(null);
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedRoom = room.trim();
    const trimmedSecondary = secondaryText.trim();
    const trimmedColor = color.trim();

    if (!trimmedTitle) {
      setError("Escribe un título para el bloque libre.");
      return;
    }
    if (
      containsDisallowedImageData(trimmedTitle) ||
      containsDisallowedImageData(trimmedRoom) ||
      containsDisallowedImageData(trimmedSecondary)
    ) {
      setError("No se permiten URLs ni contenido de imágenes en los bloques.");
      return;
    }

    const startMinutes = parseTimeToMinutes(startTime);
    const endMinutes = parseTimeToMinutes(endTime);
    if (startMinutes === null || endMinutes === null) {
      setError("Selecciona una hora de inicio y fin válidas.");
      return;
    }
    if (endMinutes <= startMinutes) {
      setError("La hora de fin debe ser posterior a la hora de inicio.");
      return;
    }
    if (trimmedColor && !isValidScheduleHexColor(trimmedColor)) {
      setError("El color debe estar en formato hexadecimal (ej. #3B82F6).");
      return;
    }

    setError(null);
    onSave({
      id: initialBlock?.id ?? generateCustomBlockId(),
      title: trimmedTitle.slice(0, 80),
      dayOfWeek,
      startTime: startTime.trim(),
      endTime: endTime.trim(),
      startMinutes,
      endMinutes,
      room: trimmedRoom ? trimmedRoom.slice(0, 40) : null,
      secondaryText: trimmedSecondary ? trimmedSecondary.slice(0, 80) : null,
      color: trimmedColor ? trimmedColor : null,
    });
  };

  return (
    <BottomSheetDialog
      isOpen={isOpen}
      ariaLabel={initialBlock ? "Editar bloque libre" : "Nuevo bloque libre"}
      onClose={onClose}
      className="max-h-[90vh] overflow-y-auto p-5"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            {initialBlock ? "Editar bloque libre" : "Nuevo bloque libre"}
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Tutorías, laboratorio, estudio u otras actividades sin materia de M7.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar editor de bloque"
          className="rounded-xl p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
        >
          <X weight="bold" className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="space-y-1">
          <label
            htmlFor="custom-block-title"
            className="block text-xs font-semibold text-[var(--text-primary)]"
          >
            Título *
          </label>
          <input
            id="custom-block-title"
            type="text"
            maxLength={80}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Ej. Tutorías de Cálculo"
            className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 focus:border-[var(--brand-secondary)] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1 sm:col-span-1">
            <label
              htmlFor="custom-block-day"
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              Día
            </label>
            <select
              id="custom-block-day"
              value={dayOfWeek}
              onChange={(e) => setDayOfWeek(Number(e.target.value) as ScheduleDayOfWeek)}
              className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--brand-secondary)] focus:outline-none"
            >
              {DAY_OPTIONS.map((day) => (
                <option key={day} value={day}>
                  {SCHEDULE_DAY_LABELS[day]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="custom-block-start"
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              Inicio
            </label>
            <input
              id="custom-block-start"
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--brand-secondary)] focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="custom-block-end"
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              Fin
            </label>
            <input
              id="custom-block-end"
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--brand-secondary)] focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label
              htmlFor="custom-block-room"
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              Lugar (opcional)
            </label>
            <input
              id="custom-block-room"
              type="text"
              maxLength={40}
              value={room}
              onChange={(e) => setRoom(e.target.value)}
              placeholder="Ej. A2-301 o Biblioteca"
              className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 focus:border-[var(--brand-secondary)] focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="custom-block-secondary"
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              Profesor (opcional)
            </label>
            <input
              id="custom-block-secondary"
              type="text"
              maxLength={80}
              value={secondaryText}
              onChange={(e) => setSecondaryText(e.target.value)}
              placeholder="Ej. Prof. Pérez"
              className="w-full rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 focus:border-[var(--brand-secondary)] focus:outline-none"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-[var(--text-primary)]">
            Color del bloque libre
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {FREE_BLOCK_COLOR_SWATCHES.map((swatch) => {
              const isSelected = color.toLowerCase() === swatch.value.toLowerCase();
              return (
                <button
                  key={swatch.label}
                  type="button"
                  title={swatch.label}
                  aria-label={`Color ${swatch.label}`}
                  aria-pressed={isSelected}
                  onClick={() => setColor(swatch.value)}
                  className={`h-7 w-7 cursor-pointer rounded-full border-2 transition ${
                    isSelected
                      ? "scale-110 border-[var(--text-primary)] ring-2 ring-[var(--brand-secondary)]/40"
                      : "border-[var(--surface-border)] hover:scale-105"
                  }`}
                  style={{
                    backgroundColor: swatch.value || "#64748B",
                  }}
                />
              );
            })}

            <button
              type="button"
              title="Color personalizado"
              aria-label="Color personalizado"
              aria-pressed={isCustomColorSelected}
              onClick={() => colorInputRef.current?.click()}
              className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-2 border-dashed transition ${
                isCustomColorSelected
                  ? "scale-110 border-[var(--text-primary)] text-white ring-2 ring-[var(--brand-secondary)]/40"
                  : "border-[var(--surface-border)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:scale-105 hover:border-[var(--brand-secondary)]"
              }`}
              style={isCustomColorSelected ? { backgroundColor: color } : undefined}
            >
              <Plus weight="bold" className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <input
              ref={colorInputRef}
              type="color"
              aria-label="Selector de color personalizado"
              value={isCustomColorSelected ? color : "#3B82F6"}
              onChange={(e) => setColor(e.target.value)}
              className="sr-only"
            />
          </div>
        </div>

        {error ? (
          <p role="alert" className="text-xs font-medium text-red-500">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          {initialBlock && onDelete ? (
            <button
              type="button"
              disabled={isSaving}
              onClick={() => onDelete(initialBlock.id)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-500 transition hover:bg-red-500/20 disabled:opacity-50"
            >
              <Trash weight="bold" className="h-3.5 w-3.5" aria-hidden="true" />
              Eliminar
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={isSaving}>
              {initialBlock ? "Guardar" : "Agregar bloque"}
            </Button>
          </div>
        </div>
      </form>
    </BottomSheetDialog>
  );
}
