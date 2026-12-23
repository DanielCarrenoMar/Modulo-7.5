import {
  BookOpen,
  CalendarBlank,
  ChatCircleDots,
  Clock,
  Folder,
  PencilSimple,
  Rows,
  SquaresFour,
  type Icon,
} from "@phosphor-icons/react";
import { PageLayout } from "../../../app/layout/PageLayout.tsx";
import type { CoursesViewMode, DefaultStartTab } from "@modulo7/shared";
import { useState, type CSSProperties, type FormEvent } from "react";
import { Drawer } from "vaul";
import {
  setStoredCoursesView,
  setStoredCustomPalettes,
  setStoredDefaultStartTab,
  useActivePaletteId,
  useCoursesViewPreference,
  useCustomPalettes,
  useDefaultStartTabPreference,
} from "../../../lib/ui/preferences/preferencesStore.ts";
import {
  DEFAULT_CUSTOM_PALETTE_TOKENS,
  PREDEFINED_PALETTES,
  createCustomPaletteId,
  derivePaletteCssVariables,
  type LocalPalette,
  type PaletteCoreTokens,
} from "../../../lib/ui/theme/palettes.ts";
import { applyActivePalettePreference } from "../../../lib/ui/theme/ThemeProvider.tsx";
import { Card } from "../../../component/Card.tsx";
import { PaletteColorPickerModal } from "./component/PaletteColorPickerModal.tsx";
import { SettingsGroup } from "../component/SettingsShared.tsx";

const PALETTE_TOKEN_FIELDS: ReadonlyArray<{
  key: keyof PaletteCoreTokens;
  label: string;
  cssVar: string;
}> = [
  { key: "surfaceBg", label: "Fondo", cssVar: "--surface-bg" },
  { key: "surfaceCard", label: "Tarjeta", cssVar: "--surface-card" },
  { key: "textPrimary", label: "Texto principal", cssVar: "--text-primary" },
  { key: "brandPrimary", label: "Color primario", cssVar: "--brand-primary" },
  { key: "brandSecondary", label: "Color secundario", cssVar: "--brand-secondary" },
  { key: "danger", label: "Peligro", cssVar: "--danger" },
];

const LIGHT_PALETTE_TOKENS: PaletteCoreTokens =
  PREDEFINED_PALETTES.find((palette) => palette.id === "preset-claro")?.tokens ??
  DEFAULT_CUSTOM_PALETTE_TOKENS;

const COURSES_VIEW_OPTIONS: ReadonlyArray<{
  value: CoursesViewMode;
  label: string;
  icon: Icon;
}> = [
  {
    value: "blocks",
    label: "Bloques",
    icon: SquaresFour,
  },
  {
    value: "tabs",
    label: "Carpetas",
    icon: Folder,
  },
  {
    value: "list",
    label: "Filas",
    icon: Rows,
  },
];

const START_TAB_OPTIONS: ReadonlyArray<{
  value: DefaultStartTab;
  label: string;
  icon: Icon;
}> = [
  { value: "courses", label: "Materias", icon: BookOpen },
  { value: "schedule", label: "Horario", icon: Clock },
  { value: "calendar", label: "Calendario", icon: CalendarBlank },
  { value: "chat", label: "Chat", icon: ChatCircleDots },
];

interface PaletteEditorState {
  editingId: string | null;
  name: string;
  tokens: PaletteCoreTokens;
  defaultTokens: PaletteCoreTokens;
}

export function AppearanceSettingsPage() {
  const activePaletteId = useActivePaletteId();
  const customPalettes = useCustomPalettes();
  const currentCoursesView = useCoursesViewPreference();
  const currentStartTab = useDefaultStartTabPreference();
  const [editorState, setEditorState] = useState<PaletteEditorState | null>(null);
  const [activeColorField, setActiveColorField] = useState<keyof PaletteCoreTokens | null>(null);

  function handleOpenCreatePalette() {
    setEditorState({
      editingId: null,
      name: "",
      tokens: { ...LIGHT_PALETTE_TOKENS },
      defaultTokens: { ...LIGHT_PALETTE_TOKENS },
    });
  }

  function handleOpenEditPalette(palette: LocalPalette) {
    setEditorState({
      editingId: palette.id,
      name: palette.name,
      tokens: { ...palette.tokens },
      defaultTokens: { ...palette.tokens },
    });
  }

  function handleOpenTemplatePalette(palette: LocalPalette) {
    setEditorState({
      editingId: null,
      name: `${palette.name} (copia)`,
      tokens: { ...palette.tokens },
      defaultTokens: { ...palette.tokens },
    });
  }

  function handleDeleteCustomPalette(paletteId: string) {
    const remaining = customPalettes.filter((item) => item.id !== paletteId);
    setStoredCustomPalettes(remaining);
    if (activePaletteId === paletteId) {
      applyActivePalettePreference(null, remaining);
    }
    if (editorState?.editingId === paletteId) {
      setEditorState(null);
    }
  }

  function handleSavePalette(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editorState) {
      return;
    }
    const trimmedName = editorState.name.trim() || "Mi paleta";
    if (editorState.editingId) {
      const updatedList = customPalettes.map((palette) =>
        palette.id === editorState.editingId
          ? { ...palette, name: trimmedName, tokens: { ...editorState.tokens } }
          : palette,
      );
      setStoredCustomPalettes(updatedList);
      applyActivePalettePreference(editorState.editingId, updatedList);
    } else {
      const newPalette: LocalPalette = {
        id: createCustomPaletteId(trimmedName),
        name: trimmedName,
        isCustom: true,
        tokens: { ...editorState.tokens },
      };
      const updatedList = [...customPalettes, newPalette];
      setStoredCustomPalettes(updatedList);
      applyActivePalettePreference(newPalette.id, updatedList);
    }
    setEditorState(null);
  }

  const previewCssVars = editorState
    ? (derivePaletteCssVariables(editorState.tokens) as CSSProperties)
    : undefined;

  return (
    <PageLayout title="Apariencia" isSubmodule backTo="/settings" contentWidth="narrow">
      <section className="space-y-4">
      <Card className="space-y-3">
        <div>
          <h2 className="text-xs font-semibold tracking-tight text-[var(--brand-secondary)]">
            Paletas de colores locales
          </h2>
        </div>

        <div className="space-y-2">
          {PREDEFINED_PALETTES.map((palette) => {
            const isSelected = activePaletteId === palette.id;
            return (
              <div
                key={palette.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)]/60 p-2"
              >
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    applyActivePalettePreference(palette.id);
                  }}
                  className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold transition ${
                    isSelected
                      ? "bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                      : "text-[var(--text-primary)] hover:bg-[var(--surface-card)]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/15"
                    style={{ backgroundColor: palette.tokens.brandPrimary }}
                  />
                  <span className="truncate">{palette.name}</span>
                </button>
                <button
                  type="button"
                  aria-label={`Personalizar plantilla ${palette.name}`}
                  title={`Personalizar plantilla ${palette.name}`}
                  onClick={() => {
                    handleOpenTemplatePalette(palette);
                  }}
                  className="shrink-0 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] p-1.5 text-[var(--text-secondary)] transition hover:border-[var(--brand-secondary)] hover:text-[var(--text-primary)]"
                >
                  <PencilSimple className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>

        {customPalettes.length > 0 ? (
          <div className="space-y-2 pt-1">
            <p className="text-[11px] font-semibold tracking-wide text-[var(--text-secondary)] uppercase">
              Mis paletas
            </p>
            {customPalettes.map((palette) => {
              const isSelected = activePaletteId === palette.id;
              return (
                <div
                  key={palette.id}
                  className="flex items-center justify-between gap-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)]/60 p-2"
                >
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      applyActivePalettePreference(palette.id);
                    }}
                    className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold transition ${
                      isSelected
                        ? "bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                        : "text-[var(--text-primary)] hover:bg-[var(--surface-card)]"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/15"
                      style={{ backgroundColor: palette.tokens.brandPrimary }}
                    />
                    <span className="truncate">{palette.name}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Editar ${palette.name}`}
                    title={`Editar ${palette.name}`}
                    onClick={() => {
                      handleOpenEditPalette(palette);
                    }}
                    className="shrink-0 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] p-1.5 text-[var(--text-secondary)] transition hover:border-[var(--brand-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <PencilSimple className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Eliminar ${palette.name}`}
                    onClick={() => {
                      handleDeleteCustomPalette(palette.id);
                    }}
                    className="shrink-0 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] px-2 py-1 text-[11px] font-medium text-[var(--danger)]"
                  >
                    Eliminar
                  </button>
                </div>
              );
            })}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              applyActivePalettePreference(null);
            }}
            className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)]"
          >
            Restablecer paleta por defecto
          </button>
          <button
            type="button"
            onClick={handleOpenCreatePalette}
            className="rounded-xl bg-[var(--brand-primary)] px-3 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
          >
            Crear paleta
          </button>
        </div>
      </Card>

      <SettingsGroup title="Diseño de materias">
        <div className="grid grid-cols-1 gap-2.5 p-4 sm:grid-cols-3">
          {COURSES_VIEW_OPTIONS.map((option) => {
            const isSelected = currentCoursesView === option.value;
            const OptionIcon = option.icon;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  setStoredCoursesView(option.value);
                }}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-3 text-left transition ${
                  isSelected
                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                    : "border-[var(--surface-border)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:border-[var(--brand-secondary)]"
                }`}
              >
                <span className="text-sm font-semibold">{option.label}</span>
                <OptionIcon
                  className={`h-4 w-4 shrink-0 ${
                    isSelected ? "text-[var(--brand-primary-fg)]" : "text-[var(--text-secondary)]"
                  }`}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
      </SettingsGroup>

      <SettingsGroup title="Pestaña inicial">
        <div className="grid grid-cols-2 gap-2.5 p-4 sm:grid-cols-4">
          {START_TAB_OPTIONS.map((option) => {
            const isSelected = currentStartTab === option.value;
            const OptionIcon = option.icon;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  setStoredDefaultStartTab(option.value);
                }}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-3 text-left transition ${
                  isSelected
                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                    : "border-[var(--surface-border)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:border-[var(--brand-secondary)]"
                }`}
              >
                <span className="text-sm font-semibold">{option.label}</span>
                <OptionIcon
                  className={`h-4 w-4 shrink-0 ${
                    isSelected ? "text-[var(--brand-primary-fg)]" : "text-[var(--text-secondary)]"
                  }`}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
      </SettingsGroup>

      {editorState ? (
        <Drawer.Root
          open
          dismissible={activeColorField === null}
          onOpenChange={(open) => {
            if (!open) {
              setEditorState(null);
              setActiveColorField(null);
            }
          }}
        >
          <Drawer.Portal>
            <Drawer.Overlay className="fixed inset-0 z-40 bg-black/45" />
            <Drawer.Content
              aria-label={editorState.editingId ? "Editar paleta" : "Editor de paleta de colores"}
              className="fixed inset-x-0 bottom-0 z-40 mx-auto flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-3xl border border-b-0 border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-primary)] shadow-2xl outline-none"
            >
              <div className="shrink-0 px-4 pt-3 pb-2">
                <Drawer.Handle className="mx-auto mb-3 bg-[var(--surface-border)]" />
                <Drawer.Title className="text-sm font-semibold text-[var(--text-primary)]">
                  {editorState.editingId ? "Editar paleta" : "Personalizar paleta"}
                </Drawer.Title>
                <Drawer.Description className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Ajusta el nombre y los colores de tu paleta local.
                </Drawer.Description>
              </div>

              <form
                onSubmit={handleSavePalette}
                className="space-y-3 overflow-y-auto px-4 pt-2"
                style={{ paddingBottom: "calc(1.25rem + env(safe-area-inset-bottom))" }}
              >
                <div className="space-y-1">
                  <label
                    htmlFor="palette-name-input"
                    className="block text-xs font-semibold text-[var(--text-primary)]"
                  >
                    Nombre de la paleta
                  </label>
                  <input
                    id="palette-name-input"
                    type="text"
                    value={editorState.name}
                    onChange={(event) => {
                      setEditorState({ ...editorState, name: event.target.value });
                    }}
                    placeholder="Ej. UCAB Bosque"
                    className="w-full rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {PALETTE_TOKEN_FIELDS.map((field) => (
                    <div
                      key={field.key}
                      className="relative flex items-center justify-between gap-2 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-elevated)]/60 px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    >
                      <button
                        type="button"
                        aria-label={`Selector visual (${field.key})`}
                        onClick={() => {
                          setActiveColorField(field.key);
                        }}
                        className="flex w-full items-center justify-between gap-2 text-left"
                      >
                        <span className="truncate">{field.label}</span>
                        <span
                          aria-hidden="true"
                          className="h-6 w-8 shrink-0 rounded border border-black/15"
                          style={{ backgroundColor: editorState.tokens[field.key] }}
                        />
                      </button>
                      <label htmlFor={`palette-token-${field.key}`} className="sr-only">
                        {field.label}
                      </label>
                      <input
                        id={`palette-token-${field.key}`}
                        type="color"
                        value={editorState.tokens[field.key]}
                        onChange={(event) => {
                          setEditorState({
                            ...editorState,
                            tokens: {
                              ...editorState.tokens,
                              [field.key]: event.target.value,
                            },
                          });
                        }}
                        className="sr-only"
                      />
                    </div>
                  ))}
                </div>

                <div
                  data-testid="palette-live-preview"
                  style={previewCssVars}
                  className="space-y-2 rounded-xl border p-3"
                >
                  <p className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
                    Vista previa: {editorState.name.trim() || "Mi paleta"}
                  </p>
                  <div className="flex items-center gap-2">
                    <span
                      className="rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                      style={{
                        backgroundColor: "var(--brand-primary)",
                        color: "var(--brand-primary-fg)",
                      }}
                    >
                      Primario
                    </span>
                    <span
                      className="rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                      style={{
                        backgroundColor: "var(--brand-secondary-soft)",
                        color: "var(--brand-secondary)",
                      }}
                    >
                      Secundario
                    </span>
                    <span
                      className="rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                      style={{
                        backgroundColor: "var(--danger-soft)",
                        color: "var(--danger)",
                      }}
                    >
                      Alerta
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setEditorState(null);
                      setActiveColorField(null);
                    }}
                    className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
                  >
                    Guardar paleta
                  </button>
                </div>
              </form>

              {activeColorField ? (
                <PaletteColorPickerModal
                  key={activeColorField}
                  isOpen
                  label={
                    PALETTE_TOKEN_FIELDS.find((field) => field.key === activeColorField)?.label ??
                    ""
                  }
                  initialColor={editorState.tokens[activeColorField]}
                  defaultColor={editorState.defaultTokens[activeColorField]}
                  onCancel={() => {
                    setActiveColorField(null);
                  }}
                  onSave={(hexColor) => {
                    setEditorState((prev) =>
                      prev
                        ? {
                            ...prev,
                            tokens: {
                              ...prev.tokens,
                              [activeColorField]: hexColor,
                            },
                          }
                        : prev,
                    );
                    setActiveColorField(null);
                  }}
                />
              ) : null}
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      ) : null}
    </section>
    </PageLayout>
  );
}
