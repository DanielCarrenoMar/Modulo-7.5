import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  cancelInFlightRevalidations,
  storageUsageQueryOptions,
} from "../../../lib/canvas/queries.ts";
import {
  formatLastSyncedLabel,
  setLastSyncedAt,
  useIsCellularConnection,
  useIsInstalledWebApp,
  useIsNetworkTypeSupported,
  useIsSyncing,
  useLastSyncedAt,
} from "../../../lib/pwa/connectivity.ts";
import {
  clearAllOfflineStorage,
  clearCachedRequests,
  clearCourseFileDownloads,
} from "../../../lib/storage/db.ts";
import {
  getStoredAutoDownloadLimitMb,
  setStoredAutoDownloadLimitMb,
  setStoredOfflineSyncEnabled,
  setStoredOfflineSyncOnCellular,
  useOfflineSyncEnabled,
  useOfflineSyncOnCellular,
  usePat,
} from "../../../lib/storage/preferences.ts";
import {
  cancelInFlightAutoOfflineSync,
  cancelInFlightOfflineSync,
  syncFavoriteCoursesOffline,
} from "../../../lib/sync/offlineSync.ts";
import { Card } from "../../../ui/Card.tsx";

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

export function OfflineStorageSection() {
  const queryClient = useQueryClient();
  const token = usePat() ?? "";
  const [limitDraft, setLimitDraft] = useState<string>(() =>
    String(getStoredAutoDownloadLimitMb()),
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const isGlobalSyncing = useIsSyncing();
  const isInstalledWebApp = useIsInstalledWebApp();
  const isCellular = useIsCellularConnection();
  const isNetworkTypeSupported = useIsNetworkTypeSupported();
  const offlineSyncEnabled = useOfflineSyncEnabled();
  const offlineSyncOnCellular = useOfflineSyncOnCellular();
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

  function handleToggleCellularSync() {
    if (!offlineSyncEnabled) {
      return;
    }
    const nextEnabled = !offlineSyncOnCellular;
    setStoredOfflineSyncOnCellular(nextEnabled);
    if (!nextEnabled && isCellular) {
      cancelInFlightAutoOfflineSync();
    }
  }

  async function handleSyncNow() {
    if (!token || isSyncing || !offlineSyncEnabled) {
      return;
    }
    setIsSyncing(true);
    try {
      await syncFavoriteCoursesOffline(token, { trigger: "manual" });
      await queryClient.invalidateQueries({ queryKey: ["offline"] });
    } finally {
      setIsSyncing(false);
    }
  }

  return (
    <Card className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">Almacenamiento offline</h3>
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

      <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)]/60 px-3 py-2.5">
        <div className="min-w-0 space-y-0.5">
          <span
            id="offline-sync-cellular-label"
            className="block text-xs font-semibold text-[var(--text-primary)]"
          >
            Sincronización automática con datos móviles
          </span>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {!offlineSyncEnabled
              ? "Activa primero la sincronización offline para configurar el uso de datos móviles."
              : isCellular && !offlineSyncOnCellular
                ? "Pausada automáticamente porque estás usando datos móviles."
                : !isNetworkTypeSupported
                  ? "Permite sincronizar en segundo plano usando datos móviles (tu navegador no informa el tipo de red actual)."
                  : "Permite sincronizar materias y archivos automáticamente cuando uses datos móviles."}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={offlineSyncOnCellular}
          aria-labelledby="offline-sync-cellular-label"
          disabled={!offlineSyncEnabled}
          onClick={handleToggleCellularSync}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition disabled:opacity-60 ${
            offlineSyncOnCellular && offlineSyncEnabled
              ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]"
              : "border-[var(--surface-border)] bg-[var(--surface-card)]"
          }`}
        >
          <span
            aria-hidden="true"
            className={`inline-block h-4 w-4 rounded-full transition-transform ${
              offlineSyncOnCellular && offlineSyncEnabled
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
                  <p className="truncate text-xs font-semibold text-[var(--text-primary)]">Otros</p>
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
  );
}
