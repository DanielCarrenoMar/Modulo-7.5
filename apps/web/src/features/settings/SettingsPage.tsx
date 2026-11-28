import type { CoursesViewMode } from "@modulo7/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type CSSProperties, type FormEvent } from "react";
import {
  cancelInFlightRevalidations,
  storageUsageQueryOptions,
} from "../../lib/canvas/queries.ts";
import {
  formatLastSyncedLabel,
  setLastSyncedAt,
  useIsInstalledWebApp,
  useIsSyncing,
  useLastSyncedAt,
} from "../../lib/pwa/connectivity.ts";
import {
  clearAllOfflineStorage,
  clearCachedRequests,
  clearCourseFileDownloads,
} from "../../lib/storage/db.ts";
import {
  getStoredAutoDownloadLimitMb,
  setStoredAutoDownloadLimitMb,
  setStoredCoursesView,
  setStoredCustomPalettes,
  setStoredOfflineSyncEnabled,
  setStoredPat,
  useActivePaletteId,
  useCoursesViewPreference,
  useCustomPalettes,
  useOfflineSyncEnabled,
  usePat,
} from "../../lib/storage/preferences.ts";
import {
  cancelInFlightOfflineSync,
  syncFavoriteCoursesOffline,
} from "../../lib/sync/offlineSync.ts";
import {
  DEFAULT_CUSTOM_PALETTE_TOKENS,
  PREDEFINED_PALETTES,
  createCustomPaletteId,
  derivePaletteCssVariables,
  type LocalPalette,
  type PaletteCoreTokens,
} from "../../lib/theme/palettes.ts";
import { applyActivePalettePreference } from "../../lib/theme/ThemeProvider.tsx";
import { Card } from "../../ui/Card.tsx";

const COURSES_VIEW_OPTIONS: ReadonlyArray<{ value: CoursesViewMode; label: string }> = [
  { value: "blocks", label: "Bloques" },
  { value: "list", label: "Lista" },
];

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

function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  const kilobytes = bytes / 1024;
  if (kilobytes < 1024) {
    return `${kilobytes.toFixed(kilobytes >= 100 ? 0 : 1)} KB`;
  }
  return `${(kilobytes / 1024).toFixed(2)} MB`;
}

interface PaletteEditorState {
  editingId: string | null;
  name: string;
  tokens: PaletteCoreTokens;
}

export function SettingsPage() {
  const queryClient = useQueryClient();
  const token = usePat() ?? "";
  const currentCoursesView = useCoursesViewPreference();
  const activePaletteId = useActivePaletteId();
  const customPalettes = useCustomPalettes();

  const [limitDraft, setLimitDraft] = useState<string>(() =>
    String(getStoredAutoDownloadLimitMb()),
  );
  const [editorState, setEditorState] = useState<PaletteEditorState | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const isGlobalSyncing = useIsSyncing();
  const isInstalledWebApp = useIsInstalledWebApp();
  const offlineSyncEnabled = useOfflineSyncEnabled();
  const lastSyncedAt = useLastSyncedAt();
  const lastSyncedLabel = formatLastSyncedLabel(lastSyncedAt);
  const syncing = isSyncing || isGlobalSyncing;

  const storageUsageQuery = useQuery(storageUsageQueryOptions());
  const courseStorageUsage = storageUsageQuery.data?.courses ?? [];
  const cachedRequestsUsage = storageUsageQuery.data?.cachedRequests ?? {
    totalBytes: 0,
    entryCount: 0,
  };
  const hasCachedRequests =
    cachedRequestsUsage.entryCount > 0 || cachedRequestsUsage.totalBytes > 0;
  const hasStoredData = courseStorageUsage.length > 0 || hasCachedRequests;
  const totalStorageBytes =
    courseStorageUsage.reduce((acc, item) => acc + item.totalBytes, 0) +
    cachedRequestsUsage.totalBytes;

  function handleLogout() {
    setStoredPat(null);
    queryClient.clear();
  }

  function handleLimitChange(rawValue: string) {
    setLimitDraft(rawValue);
    const trimmed = rawValue.trim();
    if (trimmed.length === 0) {
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed >= 0) {
      setStoredAutoDownloadLimitMb(parsed);
    }
  }

  function handleOpenCreatePalette() {
    setEditorState({
      editingId: null,
      name: "",
      tokens: { ...DEFAULT_CUSTOM_PALETTE_TOKENS },
    });
  }

  function handleOpenEditPalette(palette: LocalPalette) {
    setEditorState({
      editingId: palette.id,
      name: palette.name,
      tokens: { ...palette.tokens },
    });
  }

  function handleDuplicatePalette(palette: LocalPalette) {
    setEditorState({
      editingId: null,
      name: `${palette.name} (copia)`,
      tokens: { ...palette.tokens },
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

  async function handleClearCourseDownloads(courseId: number) {
    await clearCourseFileDownloads(courseId);
    await queryClient.invalidateQueries({ queryKey: ["offline"] });
  }

  async function handleClearCachedRequests() {
    cancelInFlightOfflineSync();
    cancelInFlightRevalidations();
    await clearCachedRequests();
    setLastSyncedAt(null);
    queryClient.removeQueries({ queryKey: ["canvas"] });
    await queryClient.invalidateQueries({ queryKey: ["offline"] });
  }

  async function handleClearAllDownloads() {
    cancelInFlightOfflineSync();
    cancelInFlightRevalidations();
    await clearAllOfflineStorage();
    setLastSyncedAt(null);
    queryClient.removeQueries({ queryKey: ["canvas"] });
    await queryClient.invalidateQueries({ queryKey: ["offline"] });
  }

  function handleToggleOfflineSync() {
    const nextEnabled = !offlineSyncEnabled;
    setStoredOfflineSyncEnabled(nextEnabled);
    if (!nextEnabled) {
      cancelInFlightOfflineSync();
    }
  }

  async function handleSyncNow() {
    if (!token || isSyncing || !offlineSyncEnabled) {
      return;
    }
    setIsSyncing(true);
    try {
      await syncFavoriteCoursesOffline(token);
      await queryClient.invalidateQueries({ queryKey: ["offline"] });
    } finally {
      setIsSyncing(false);
    }
  }

  const previewCssVars = editorState
    ? (derivePaletteCssVariables(editorState.tokens) as CSSProperties)
    : undefined;

  return (
    <section className="space-y-4">
      <Card className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Paletas de colores locales
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Personaliza los colores de la interfaz. Todo se guarda únicamente en tu dispositivo.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {PREDEFINED_PALETTES.filter(
            (palette) => palette.id === "preset-claro" || palette.id === "preset-oscuro",
          ).map((palette) => {
            const isSelected = activePaletteId === palette.id;
            return (
              <button
                key={palette.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  applyActivePalettePreference(palette.id);
                }}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  isSelected
                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                    : "border-[var(--surface-border)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:border-[var(--brand-secondary)]"
                }`}
              >
                {palette.name}
              </button>
            );
          })}
        </div>

        <div className="space-y-2">
          {PREDEFINED_PALETTES.filter(
            (palette) => palette.id !== "preset-claro" && palette.id !== "preset-oscuro",
          ).map((palette) => {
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
                  aria-label={`Duplicar ${palette.name}`}
                  onClick={() => {
                    handleDuplicatePalette(palette);
                  }}
                  className="shrink-0 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--brand-secondary)] hover:text-[var(--text-primary)]"
                >
                  Duplicar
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
                    onClick={() => {
                      handleOpenEditPalette(palette);
                    }}
                    className="shrink-0 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--brand-secondary)]"
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    aria-label={`Duplicar ${palette.name}`}
                    onClick={() => {
                      handleDuplicatePalette(palette);
                    }}
                    className="shrink-0 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--brand-secondary)]"
                  >
                    Duplicar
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
            onClick={handleOpenCreatePalette}
            className="rounded-xl bg-[var(--brand-primary)] px-3 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
          >
            Crear paleta
          </button>
          <button
            type="button"
            onClick={() => {
              applyActivePalettePreference(null);
            }}
            className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)]"
          >
            Restablecer paleta por defecto
          </button>
        </div>

        {editorState ? (
          <form
            onSubmit={handleSavePalette}
            className="space-y-3 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)]/50 p-3"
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
                className="w-full rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {PALETTE_TOKEN_FIELDS.map((field) => (
                <label
                  key={field.key}
                  htmlFor={`palette-token-${field.key}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                >
                  <span className="truncate">{field.label}</span>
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
                    className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                </label>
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

            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
              >
                Guardar paleta
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditorState(null);
                }}
                className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-card)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)]"
              >
                Cancelar
              </button>
            </div>
          </form>
        ) : null}
      </Card>

      <Card className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Almacenamiento offline
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Configura la sincronización automática, el límite de descarga y los datos guardados en
            este dispositivo.
          </p>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)]/60 px-3 py-2.5">
          <div className="min-w-0 space-y-0.5">
            <span
              id="offline-sync-label"
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              Sincronización offline
            </span>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {!isInstalledWebApp && !offlineSyncEnabled
                ? "Desactivada automáticamente porque no estás usando la web app instalada."
                : "Sincroniza tus materias favoritas y archivos en segundo plano para usarlos sin conexión."}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={offlineSyncEnabled}
            aria-labelledby="offline-sync-label"
            onClick={handleToggleOfflineSync}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition ${
              offlineSyncEnabled
                ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]"
                : "border-[var(--surface-border)] bg-[var(--surface-card)]"
            }`}
          >
            <span
              aria-hidden="true"
              className={`inline-block h-4 w-4 rounded-full transition-transform ${
                offlineSyncEnabled
                  ? "translate-x-5 bg-[var(--brand-primary-fg)]"
                  : "translate-x-1 bg-[var(--text-secondary)]"
              }`}
            />
          </button>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="space-y-1">
            <label
              htmlFor="auto-download-limit-input"
              className="block text-xs font-semibold text-[var(--text-primary)]"
            >
              Límite de descarga automática (MB)
            </label>
            <input
              id="auto-download-limit-input"
              type="number"
              min={0}
              step={1}
              disabled={!offlineSyncEnabled}
              value={limitDraft}
              onChange={(event) => {
                handleLimitChange(event.target.value);
              }}
              className="w-28 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-1.5 text-sm text-[var(--text-primary)] disabled:opacity-60"
            />
          </div>
          <button
            type="button"
            disabled={syncing || !offlineSyncEnabled}
            onClick={() => {
              void handleSyncNow();
            }}
            className="rounded-xl border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-3 py-2 text-xs font-semibold text-[var(--brand-secondary)] transition hover:border-[var(--brand-secondary)] disabled:opacity-60"
          >
            {syncing ? "Sincronizando..." : "Sincronizar ahora"}
          </button>
        </div>

        {lastSyncedLabel ? (
          <p className="text-xs text-[var(--text-secondary)]">
            Última sincronización: {lastSyncedLabel}
          </p>
        ) : null}

        {!hasStoredData ? (
          <p className="text-xs text-[var(--text-secondary)]">
            0 B — Sin descargas ni datos cacheados en este dispositivo.
          </p>
        ) : (
          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Espacio total usado: {formatStorageBytes(totalStorageBytes)}
            </p>
            <ul className="space-y-2">
              {courseStorageUsage.map((entry) => (
                <li
                  key={entry.courseId}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)]/60 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {entry.courseName}
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {formatStorageBytes(entry.totalBytes)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Borrar descargas de ${entry.courseName}`}
                    onClick={() => {
                      void handleClearCourseDownloads(entry.courseId);
                    }}
                    className="shrink-0 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--danger)]"
                  >
                    Borrar
                  </button>
                </li>
              ))}
              {hasCachedRequests ? (
                <li
                  key="cached-requests"
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)]/60 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      Otros
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Peticiones cacheadas (cursos, pantallas de inicio, etc.) ·{" "}
                      {formatStorageBytes(cachedRequestsUsage.totalBytes)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Borrar otros datos cacheados"
                    onClick={() => {
                      void handleClearCachedRequests();
                    }}
                    className="shrink-0 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--danger)]"
                  >
                    Borrar
                  </button>
                </li>
              ) : null}
            </ul>
            <button
              type="button"
              onClick={() => {
                void handleClearAllDownloads();
              }}
              className="w-full rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--danger)] transition hover:brightness-95"
            >
              Limpiar todo
            </button>
          </div>
        )}
      </Card>

      <Card className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Vista de materias</h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Elige si prefieres ver tus cursos en bloques con portada o en lista compacta.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {COURSES_VIEW_OPTIONS.map((option) => {
            const isSelected = currentCoursesView === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  setStoredCoursesView(option.value);
                }}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  isSelected
                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                    : "border-[var(--surface-border)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:border-[var(--brand-secondary)]"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </Card>

      <Card className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Sesión y privacidad</h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Al cerrar sesión se elimina tu token de acceso personal de este dispositivo.
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-2.5 text-sm font-semibold text-[var(--danger)] transition hover:brightness-95 dark:hover:brightness-110"
        >
          Cerrar sesión y borrar token
        </button>
      </Card>
    </section>
  );
}
