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
import { ArrowCounterClockwise, Check, X } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

export interface ScheduleCustomizationPanelProps {
  customization: ScheduleCustomization;
  onChange: (next: ScheduleCustomization) => void;
  onClose: () => void;
}

type CategoryId =
  | "blockStyle"
  | "canvasTheme"
  | "cornerStyle"
  | "gridLineStyle"
  | "fontPreset"
  | "decorationPreset"
  | "fieldVisibility";

const CATEGORIES: readonly { id: CategoryId; label: string }[] = [
  { id: "blockStyle", label: "Bloques" },
  { id: "canvasTheme", label: "Fondo" },
  { id: "cornerStyle", label: "Esquinas" },
  { id: "gridLineStyle", label: "Grilla" },
  { id: "fontPreset", label: "Fuente" },
  { id: "decorationPreset", label: "Decoración" },
  { id: "fieldVisibility", label: "Datos" },
];

const BLOCK_STYLE_OPTIONS: readonly { value: ScheduleBlockStyle; label: string }[] = [
  { value: "pastel", label: "Pastel" },
  { value: "outline", label: "Outline" },
  { value: "dotted", label: "Punteado" },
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
  { value: "display_outline", label: "Display" },
];

const DECORATION_OPTIONS: readonly { value: ScheduleDecorationPreset; label: string }[] = [
  { value: "none", label: "Ninguna" },
  { value: "stars", label: "Estrellas" },
  { value: "sparkles", label: "Destellos" },
  { value: "dots", label: "Puntos" },
];

type VisibilityFieldKey = "showRoom" | "showProfessor" | "showNrc";

const VISIBILITY_OPTIONS: readonly { key: VisibilityFieldKey; label: string }[] = [
  { key: "showRoom", label: "Salón" },
  { key: "showProfessor", label: "Profesor" },
  { key: "showNrc", label: "NRC" },
];

function BlockStylePreview({ style }: { style: ScheduleBlockStyle }) {
  if (style === "solid") {
    return (
      <div
        aria-hidden="true"
        className="flex h-9 w-12 flex-col justify-center gap-1 rounded-md bg-[var(--brand-primary)] px-1.5 lg:h-12 lg:w-16 lg:gap-1.5 lg:px-2"
      >
        <span className="h-1.5 w-4/5 rounded-full bg-white/95" />
        <span className="h-1 w-3/5 rounded-full bg-white/70" />
      </div>
    );
  }

  if (style === "outline") {
    return (
      <div
        aria-hidden="true"
        className="flex h-9 w-12 flex-col justify-center gap-1 rounded-md border-2 border-[var(--brand-primary)] bg-[var(--surface-card)] px-1.5 lg:h-12 lg:w-16 lg:gap-1.5 lg:px-2"
      >
        <span className="h-1.5 w-4/5 rounded-full bg-[var(--brand-primary)]" />
        <span className="h-1 w-3/5 rounded-full bg-[var(--text-secondary)]/45" />
      </div>
    );
  }

  if (style === "dotted") {
    return (
      <div
        aria-hidden="true"
        className="flex h-9 w-12 flex-col justify-center gap-1 rounded-md border-2 border-dotted border-[var(--brand-primary)] px-1.5 lg:h-12 lg:w-16 lg:gap-1.5 lg:px-2"
        style={{
          backgroundColor: "color-mix(in srgb, var(--brand-primary) 10%, var(--surface-card))",
        }}
      >
        <span className="h-1.5 w-4/5 rounded-full bg-[var(--brand-primary)]" />
        <span className="h-1 w-3/5 rounded-full bg-[var(--text-secondary)]/45" />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="flex h-9 w-12 flex-col justify-center gap-1 rounded-md border border-[var(--brand-primary)]/45 px-1.5 lg:h-12 lg:w-16 lg:gap-1.5 lg:px-2"
      style={{
        backgroundColor: "color-mix(in srgb, var(--brand-primary) 16%, var(--surface-card))",
      }}
    >
      <span className="h-1.5 w-4/5 rounded-full bg-[var(--text-primary)]/80" />
      <span className="h-1 w-3/5 rounded-full bg-[var(--text-secondary)]/55" />
    </div>
  );
}

function CanvasThemePreview({ theme }: { theme: ScheduleCanvasTheme }) {
  const palette =
    theme === "light"
      ? {
          bg: "#FFFFFF",
          header: "#F1F5F9",
          line: "rgba(148, 163, 184, 0.35)",
          blockA: "#3463A7",
          blockB: "#1B77AD",
          border: "#CBD5E1",
        }
      : theme === "dark_solid"
        ? {
            bg: "#0B0F17",
            header: "#111827",
            line: "rgba(148, 163, 184, 0.28)",
            blockA: "#3B82F6",
            blockB: "#38BDF8",
            border: "#3F3F46",
          }
        : theme === "dark_themed"
          ? {
              bg: "radial-gradient(circle at 20% 15%, rgba(99,102,241,0.5), transparent 58%), radial-gradient(circle at 85% 85%, rgba(236,72,153,0.42), transparent 55%), #0F1021",
              header: "#161733",
              line: "rgba(165, 180, 252, 0.28)",
              blockA: "#818CF8",
              blockB: "#F472B6",
              border: "rgba(129, 140, 248, 0.45)",
            }
          : {
              bg: "var(--surface-card)",
              header: "var(--surface-elevated)",
              line: "var(--surface-border)",
              blockA: "var(--brand-primary)",
              blockB: "var(--brand-secondary)",
              border: "var(--surface-border)",
            };

  return (
    <div
      aria-hidden="true"
      className="flex h-9 w-12 flex-col overflow-hidden rounded-md border lg:h-12 lg:w-16"
      style={{ background: palette.bg, borderColor: palette.border }}
    >
      <div
        className="h-2 w-full shrink-0 lg:h-2.5"
        style={{ backgroundColor: palette.header, borderBottom: `1px solid ${palette.line}` }}
      />
      <div className="grid flex-1 grid-cols-2 gap-1 p-1 lg:gap-1.5 lg:p-1.5">
        <span className="rounded-[2px] opacity-85" style={{ backgroundColor: palette.blockA }} />
        <span
          className="mt-1.5 rounded-[2px] opacity-75"
          style={{ backgroundColor: palette.blockB }}
        />
      </div>
    </div>
  );
}

function CornerStylePreview({ style }: { style: ScheduleCornerStyle }) {
  return (
    <div
      aria-hidden="true"
      className={`flex h-9 w-12 items-center justify-center border-2 border-[var(--brand-primary)] lg:h-12 lg:w-16 ${
        style === "sharp" ? "rounded-none" : "rounded-lg"
      }`}
      style={{
        backgroundColor: "color-mix(in srgb, var(--brand-primary) 14%, var(--surface-card))",
      }}
    >
      <span
        className={`h-3 w-5 border border-[var(--brand-primary)]/60 bg-[var(--surface-card)] lg:h-4 lg:w-7 ${
          style === "sharp" ? "rounded-none" : "rounded"
        }`}
      />
    </div>
  );
}

function GridLinePreview({ style }: { style: ScheduleGridLineStyle }) {
  const lineClass =
    style === "dashed"
      ? "border-dashed border-[var(--text-primary)]/55"
      : style === "subtle"
        ? "border-solid border-[var(--text-secondary)]/25"
        : "border-solid border-[var(--text-primary)]/55";

  return (
    <div
      aria-hidden="true"
      className="grid h-9 w-12 grid-cols-2 grid-rows-2 overflow-hidden rounded-md border border-[var(--surface-border)] bg-[var(--surface-card)] lg:h-12 lg:w-16"
    >
      <span className={`border-r border-b ${lineClass}`} />
      <span className={`border-b ${lineClass}`} />
      <span className={`border-r ${lineClass}`} />
      <span />
    </div>
  );
}

function FontPresetPreview({ preset }: { preset: ScheduleFontPreset }) {
  const trackingClass =
    preset === "geometric"
      ? "tracking-widest"
      : preset === "display_outline"
        ? "tracking-wider uppercase"
        : "tracking-normal";

  return (
    <div
      aria-hidden="true"
      className="flex h-9 w-12 items-center justify-center rounded-md bg-[var(--surface-card)] text-[var(--text-primary)] lg:h-12 lg:w-16"
    >
      <span className={`text-base leading-none font-bold lg:text-xl ${trackingClass}`}>
        {preset === "display_outline" ? "AA" : "Aa"}
      </span>
    </div>
  );
}

function DecorationPreview({ preset }: { preset: ScheduleDecorationPreset }) {
  return (
    <div
      aria-hidden="true"
      className="relative flex h-9 w-12 items-center justify-center overflow-hidden rounded-md bg-[var(--surface-card)] text-[var(--brand-primary)] lg:h-12 lg:w-16"
    >
      {preset === "none" ? (
        <svg viewBox="0 0 48 36" className="h-full w-full text-[var(--text-secondary)]/35">
          <line x1="12" y1="28" x2="36" y2="8" stroke="currentColor" strokeWidth="1.75" />
        </svg>
      ) : null}

      {preset === "stars" ? (
        <svg viewBox="0 0 48 36" className="h-full w-full">
          <path
            d="M14 7l1.8 4.6L20.4 13.4l-4.6 1.8L14 19.8l-1.8-4.6-4.6-1.8 4.6-1.8z"
            fill="currentColor"
          />
          <path
            d="M34 18l1.6 4 4 1.6-4 1.6-1.6 4-1.6-4-4-1.6 4-1.6z"
            fill="currentColor"
            opacity="0.78"
          />
          <circle cx="31" cy="9" r="1.6" fill="currentColor" opacity="0.6" />
          <circle cx="12" cy="27" r="1.4" fill="currentColor" opacity="0.55" />
        </svg>
      ) : null}

      {preset === "sparkles" ? (
        <svg viewBox="0 0 48 36" className="h-full w-full">
          <path
            d="M13 8l1.6 4.2 4.2 1.6-4.2 1.6L13 19.6l-1.6-4.2-4.2-1.6 4.2-1.6z"
            fill="currentColor"
          />
          <path
            d="M33 6l2 5.2 5.2 2-5.2 2-2 5.2-2-5.2-5.2-2 5.2-2z"
            fill="currentColor"
            opacity="0.6"
          />
          <path
            d="M23 20l1.4 3.6 3.6 1.4-3.6 1.4-1.4 3.6-1.4-3.6-3.6-1.4 3.6-1.4z"
            fill="currentColor"
            opacity="0.85"
          />
        </svg>
      ) : null}

      {preset === "dots" ? (
        <svg viewBox="0 0 48 36" className="h-full w-full">
          {[8, 18, 28, 38].map((cx) =>
            [8, 18, 28].map((cy) => (
              <circle
                key={`${cx}-${cy}`}
                cx={cx}
                cy={cy}
                r="1.7"
                fill="currentColor"
                opacity="0.7"
              />
            )),
          )}
        </svg>
      ) : null}
    </div>
  );
}

function VisibilityPreview({ field, checked }: { field: VisibilityFieldKey; checked: boolean }) {
  const highlightClass = checked
    ? "bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
    : "bg-[var(--surface-border)]/70 text-[var(--text-secondary)]/60";

  return (
    <div
      aria-hidden="true"
      className="flex h-9 w-12 flex-col justify-center gap-1 rounded-md bg-[var(--surface-card)] px-1.5 lg:h-12 lg:w-16 lg:gap-1.5 lg:px-2"
    >
      <span className="h-1.5 w-4/5 rounded-full bg-[var(--text-primary)]/45" />
      <span
        className={`inline-flex items-center justify-center rounded px-1 py-0.5 text-[7px] leading-none font-bold lg:text-[9px] ${highlightClass}`}
      >
        {field === "showRoom" ? "(A1)" : field === "showProfessor" ? "Prof." : "1042"}
      </span>
    </div>
  );
}

function SquareOptionTile({
  label,
  selected,
  preview,
  onClick,
  toggleMode = false,
}: {
  label: string;
  selected: boolean;
  preview: ReactNode;
  onClick: () => void;
  toggleMode?: boolean;
}) {
  return (
    <button
      type="button"
      role={toggleMode ? "checkbox" : undefined}
      aria-checked={toggleMode ? selected : undefined}
      aria-pressed={toggleMode ? undefined : selected}
      onClick={onClick}
      className={`relative flex h-20 w-20 shrink-0 cursor-pointer flex-col items-center justify-between rounded-xl border p-2 text-center transition select-none lg:aspect-square lg:h-auto lg:w-full lg:p-2.5 ${
        selected
          ? "border-[var(--brand-primary)] bg-[var(--brand-secondary-soft)]/55 text-[var(--text-primary)] ring-1 ring-[var(--brand-primary)]"
          : "border-[var(--surface-border)] bg-[var(--surface-elevated)]/55 text-[var(--text-secondary)] hover:border-[var(--brand-secondary-border)] hover:text-[var(--text-primary)]"
      }`}
    >
      {toggleMode ? (
        <span
          aria-hidden="true"
          className={`absolute top-1.5 right-1.5 flex h-4 w-4 items-center justify-center rounded-full border transition ${
            selected
              ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
              : "border-[var(--surface-border)] bg-[var(--surface-card)] text-transparent"
          }`}
        >
          <Check weight="bold" className="h-2.5 w-2.5" />
        </span>
      ) : null}

      <div className="flex flex-1 items-center justify-center">{preview}</div>

      <span className="max-w-full truncate text-[11px] leading-tight font-medium lg:text-xs">
        {label}
      </span>
    </button>
  );
}

export function ScheduleCustomizationPanel({
  customization,
  onChange,
  onClose,
}: ScheduleCustomizationPanelProps) {
  const [activeCategory, setActiveCategory] = useState<CategoryId>("blockStyle");
  const latestRef = useRef(customization);

  useEffect(() => {
    latestRef.current = customization;
  }, [customization]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      if (document.querySelector('[role="dialog"]')) {
        return;
      }
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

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

  const activeCategoryLabel =
    CATEGORIES.find((cat) => cat.id === activeCategory)?.label ?? "Bloques";

  return (
    <aside
      aria-label="Personalizar horario"
      data-testid="schedule-customization-panel"
      className="fixed inset-x-0 bottom-0 z-40 flex flex-col border-t border-[var(--surface-border)] bg-[var(--surface-card)]/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-10px_28px_-10px_rgba(0,0,0,0.2)] backdrop-blur-xl lg:sticky lg:inset-x-auto lg:top-[5.5rem] lg:bottom-auto lg:z-10 lg:h-[calc(100dvh-7rem)] lg:min-h-[22rem] lg:w-72 lg:shrink-0 lg:overflow-hidden lg:rounded-2xl lg:border lg:bg-[var(--surface-card)] lg:pb-0 lg:shadow-none lg:backdrop-blur-none"
    >
      {/* Row 1 (mobile) / Top categories header (desktop) */}
      <div className="flex shrink-0 items-center gap-1.5 border-b border-[var(--surface-border)]/75 px-2.5 py-1.5 lg:flex-col lg:items-stretch lg:gap-2.5 lg:p-3">
        <div className="order-2 flex shrink-0 items-center gap-1 border-l border-[var(--surface-border)]/75 pl-1.5 lg:order-1 lg:justify-between lg:border-l-0 lg:pl-0">
          <span className="hidden text-sm font-semibold text-[var(--text-primary)] lg:inline">
            Personalizar
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Restablecer personalización"
              title="Restablecer"
              onClick={() => emitChange(cloneDefaultScheduleCustomization())}
              className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
            >
              <ArrowCounterClockwise weight="bold" aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Cerrar personalización"
              title="Cerrar"
              onClick={onClose}
              className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
            >
              <X weight="bold" aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Categorías de personalización"
          className="schedule-categories-scroll order-1 flex min-w-0 flex-1 items-center gap-1 overflow-x-auto lg:order-2 lg:flex-wrap lg:gap-1.5 lg:overflow-visible"
        >
          {CATEGORIES.map((category) => {
            const isSelected = activeCategory === category.id;
            return (
              <button
                key={category.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={(event) => {
                  setActiveCategory(category.id);
                  event.currentTarget.scrollIntoView?.({
                    behavior: "smooth",
                    inline: "center",
                    block: "nearest",
                  });
                }}
                className={`shrink-0 cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition ${
                  isSelected
                    ? "border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] text-[var(--brand-secondary)]"
                    : "border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                }`}
              >
                {category.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Row 2 (mobile horizontal scroll) / Vertical scroll grid (desktop) */}
      <div
        role="tabpanel"
        aria-label={activeCategoryLabel}
        data-testid="schedule-customization-options"
        className="schedule-options-scroll flex flex-nowrap items-center gap-2.5 overflow-x-auto px-3 py-2.5 lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-2 lg:content-start lg:gap-2.5 lg:overflow-x-hidden lg:overflow-y-auto lg:p-3"
      >
        {activeCategory === "blockStyle"
          ? BLOCK_STYLE_OPTIONS.map((option) => (
              <SquareOptionTile
                key={option.value}
                label={option.label}
                selected={customization.blockStyle === option.value}
                preview={<BlockStylePreview style={option.value} />}
                onClick={() => update({ blockStyle: option.value })}
              />
            ))
          : null}

        {activeCategory === "canvasTheme"
          ? CANVAS_THEME_OPTIONS.map((option) => (
              <SquareOptionTile
                key={option.value}
                label={option.label}
                selected={customization.canvasTheme === option.value}
                preview={<CanvasThemePreview theme={option.value} />}
                onClick={() => update({ canvasTheme: option.value })}
              />
            ))
          : null}

        {activeCategory === "cornerStyle"
          ? CORNER_OPTIONS.map((option) => (
              <SquareOptionTile
                key={option.value}
                label={option.label}
                selected={customization.cornerStyle === option.value}
                preview={<CornerStylePreview style={option.value} />}
                onClick={() => update({ cornerStyle: option.value })}
              />
            ))
          : null}

        {activeCategory === "gridLineStyle"
          ? GRID_LINE_OPTIONS.map((option) => (
              <SquareOptionTile
                key={option.value}
                label={option.label}
                selected={customization.gridLineStyle === option.value}
                preview={<GridLinePreview style={option.value} />}
                onClick={() => update({ gridLineStyle: option.value })}
              />
            ))
          : null}

        {activeCategory === "fontPreset"
          ? FONT_OPTIONS.map((option) => (
              <SquareOptionTile
                key={option.value}
                label={option.label}
                selected={customization.fontPreset === option.value}
                preview={<FontPresetPreview preset={option.value} />}
                onClick={() => update({ fontPreset: option.value })}
              />
            ))
          : null}

        {activeCategory === "decorationPreset"
          ? DECORATION_OPTIONS.map((option) => (
              <SquareOptionTile
                key={option.value}
                label={option.label}
                selected={customization.decorationPreset === option.value}
                preview={<DecorationPreview preset={option.value} />}
                onClick={() => update({ decorationPreset: option.value })}
              />
            ))
          : null}

        {activeCategory === "fieldVisibility"
          ? VISIBILITY_OPTIONS.map((option) => {
              const checked = customization.fieldVisibility[option.key];
              return (
                <SquareOptionTile
                  key={option.key}
                  label={option.label}
                  selected={checked}
                  toggleMode
                  preview={<VisibilityPreview field={option.key} checked={checked} />}
                  onClick={() => updateVisibility({ [option.key]: !checked })}
                />
              );
            })
          : null}
      </div>
    </aside>
  );
}
