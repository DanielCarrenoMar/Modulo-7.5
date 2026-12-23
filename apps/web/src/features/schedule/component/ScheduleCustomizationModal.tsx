import {
  cloneDefaultScheduleCustomization,
  type ScheduleBlockStyle,
  type ScheduleCanvasTheme,
  type ScheduleCornerStyle,
  type ScheduleCustomization,
  type ScheduleDecorationPreset,
  type ScheduleFontPreset,
  type ScheduleGridLineStyle,
} from "@modulo7/shared";
import { ArrowCounterClockwise, X } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import { BottomSheetDialog } from "../../../component/BottomSheetDialog.tsx";
import { Button } from "../../../component/Button.tsx";

export interface ScheduleCustomizationModalProps {
  isOpen: boolean;
  customization: ScheduleCustomization;
  onChange: (next: ScheduleCustomization) => void;
  onClose: () => void;
}

const BLOCK_STYLE_OPTIONS: readonly { value: ScheduleBlockStyle; label: string }[] = [
  { value: "pastel", label: "Pastel" },
  { value: "outline", label: "Outline" },
  { value: "solid", label: "Sólido" },
];

const CANVAS_THEME_OPTIONS: readonly { value: ScheduleCanvasTheme; label: string }[] = [
  { value: "default", label: "App" },
  { value: "light", label: "Claro" },
  { value: "dark_solid", label: "Oscuro" },
  { value: "dark_themed", label: "Temático" },
];

const CORNER_OPTIONS: readonly { value: ScheduleCornerStyle; label: string }[] = [
  { value: "rounded", label: "Redondeadas" },
  { value: "sharp", label: "Rectas" },
];

const GRID_LINE_OPTIONS: readonly { value: ScheduleGridLineStyle; label: string }[] = [
  { value: "solid", label: "Sólidas" },
  { value: "dashed", label: "Punteadas" },
  { value: "subtle", label: "Sutiles" },
];

const FONT_OPTIONS: readonly { value: ScheduleFontPreset; label: string }[] = [
  { value: "sans", label: "Sans limpia" },
  { value: "geometric", label: "Geométrica" },
  { value: "display_outline", label: "Display outline" },
];

const DECORATION_OPTIONS: readonly { value: ScheduleDecorationPreset; label: string }[] = [
  { value: "none", label: "Ninguna" },
  { value: "stars", label: "Estrellas" },
  { value: "sparkles", label: "Destellos" },
  { value: "dots", label: "Puntos" },
];

function SegmentedChoice<T extends string>({
  label,
  options,
  value,
  onSelect,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onSelect: (next: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <span className="block text-xs font-semibold text-[var(--text-primary)]">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => {
          const active = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(option.value)}
              className={`rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                active
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                  : "border-[var(--surface-border)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:border-[var(--brand-secondary)]"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function VisibilityToggle({
  label,
  description,
  checked,
  disabled = false,
  onToggle,
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: (next: boolean) => void;
}) {
  return (
    <label
      className={`flex items-center justify-between gap-3 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)]/60 px-3 py-2 ${
        disabled ? "opacity-75" : "cursor-pointer"
      }`}
    >
      <div className="min-w-0">
        <p className="text-xs font-semibold text-[var(--text-primary)]">{label}</p>
        {description ? (
          <p className="text-[11px] text-[var(--text-secondary)]">{description}</p>
        ) : null}
      </div>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onToggle(e.target.checked)}
        className="h-4 w-4 shrink-0 accent-[var(--brand-primary)]"
      />
    </label>
  );
}

export function ScheduleCustomizationModal({
  isOpen,
  customization,
  onChange,
  onClose,
}: ScheduleCustomizationModalProps) {
  const latestRef = useRef(customization);

  useEffect(() => {
    latestRef.current = customization;
  }, [customization, isOpen]);

  const emitChange = (next: ScheduleCustomization) => {
    latestRef.current = next;
    onChange(next);
  };

  const update = (patch: Partial<ScheduleCustomization>) => {
    const base = latestRef.current;
    emitChange({
      ...base,
      ...patch,
      fieldVisibility: patch.fieldVisibility ?? base.fieldVisibility,
    });
  };

  const updateVisibility = (patch: Partial<ScheduleCustomization["fieldVisibility"]>) => {
    const base = latestRef.current;
    emitChange({
      ...base,
      fieldVisibility: {
        ...base.fieldVisibility,
        ...patch,
      },
    });
  };

  return (
    <BottomSheetDialog
      isOpen={isOpen}
      ariaLabel="Personalizar horario"
      onClose={onClose}
      className="max-h-[90vh] max-w-lg overflow-y-auto p-5"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-[var(--text-primary)]">Personalizar horario</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Los colores de cada materia siempre respetan su color real en Módulo 7.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar personalización"
          className="rounded-xl p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
        >
          <X weight="bold" className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-4">
        {/* Visual controls */}
        <section className="space-y-3">
          <SegmentedChoice
            label="Estilo de bloques"
            options={BLOCK_STYLE_OPTIONS}
            value={customization.blockStyle}
            onSelect={(blockStyle) => update({ blockStyle })}
          />
          <SegmentedChoice
            label="Fondo del lienzo"
            options={CANVAS_THEME_OPTIONS}
            value={customization.canvasTheme}
            onSelect={(canvasTheme) => update({ canvasTheme })}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SegmentedChoice
              label="Esquinas"
              options={CORNER_OPTIONS}
              value={customization.cornerStyle}
              onSelect={(cornerStyle) => update({ cornerStyle })}
            />
            <SegmentedChoice
              label="Líneas de grilla"
              options={GRID_LINE_OPTIONS}
              value={customization.gridLineStyle}
              onSelect={(gridLineStyle) => update({ gridLineStyle })}
            />
          </div>
          <SegmentedChoice
            label="Tipografía"
            options={FONT_OPTIONS}
            value={customization.fontPreset}
            onSelect={(fontPreset) => update({ fontPreset })}
          />
          <SegmentedChoice
            label="Decoraciones vectoriales"
            options={DECORATION_OPTIONS}
            value={customization.decorationPreset}
            onSelect={(decorationPreset) => update({ decorationPreset })}
          />
        </section>

        {/* Visibility */}
        <section className="space-y-2 border-t border-[var(--surface-border)] pt-3">
          <h3 className="text-xs font-bold tracking-wider text-[var(--text-secondary)] uppercase">
            Parámetros visibles por bloque
          </h3>
          <div className="space-y-1.5">
            <VisibilityToggle
              label="Salón"
              checked={customization.fieldVisibility.showRoom}
              onToggle={(showRoom) => updateVisibility({ showRoom })}
            />
            <VisibilityToggle
              label="Profesor"
              checked={customization.fieldVisibility.showProfessor}
              onToggle={(showProfessor) => updateVisibility({ showProfessor })}
            />
            <VisibilityToggle
              label="NRC"
              checked={customization.fieldVisibility.showNrc}
              onToggle={(showNrc) => updateVisibility({ showNrc })}
            />
          </div>
        </section>

        <div className="flex items-center justify-between gap-2 border-t border-[var(--surface-border)] pt-3">
          <button
            type="button"
            onClick={() => onChange(cloneDefaultScheduleCustomization())}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--surface-border)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:border-[var(--brand-secondary)] hover:text-[var(--text-primary)]"
          >
            <ArrowCounterClockwise weight="bold" className="h-3.5 w-3.5" aria-hidden="true" />
            Restablecer
          </button>
          <Button type="button" onClick={onClose}>
            Listo
          </Button>
        </div>
      </div>
    </BottomSheetDialog>
  );
}
