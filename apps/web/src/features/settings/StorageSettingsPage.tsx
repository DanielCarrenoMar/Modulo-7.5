import { ArrowsClockwise, ChartPieSlice } from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { storageUsageQueryOptions } from "../../lib/canvas/queries.ts";
import {
  formatLastSyncedLabel,
  useIsCellularConnection,
  useIsInstalledWebApp,
  useIsNetworkTypeSupported,
  useIsSyncing,
  useLastSyncedAt,
} from "../../lib/pwa/connectivity.ts";
import {
  getStoredAutoDownloadLimitMb,
  setStoredAutoDownloadLimitMb,
  setStoredOfflineSyncEnabled,
  setStoredOfflineSyncOnCellular,
  useOfflineSyncEnabled,
  useOfflineSyncOnCellular,
  usePat,
} from "../../lib/storage/preferences.ts";
import {
  cancelInFlightAutoOfflineSync,
  cancelInFlightOfflineSync,
  syncFavoriteCoursesOffline,
} from "../../lib/sync/offlineSync.ts";
import { formatStorageBytes, SettingsGroup, SettingsNavRow } from "./component/SettingsShared.tsx";

export function StorageSettingsPage() {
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
  const storageUsage = storageUsageQuery.data?.courses ?? [];
  const cachedRequestsBytes = storageUsageQuery.data?.cachedRequests.totalBytes ?? 0;
  const totalStorageBytes =
    storageUsage.reduce((acc, item) => acc + item.totalBytes, 0) + cachedRequestsBytes;
  const totalFiles = storageUsage.reduce((acc, item) => acc + item.fileCount, 0);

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
    <div className="space-y-4">
      <SettingsGroup title="Uso de almacenamiento">
        <SettingsNavRow
          to="/settings/storage/usage"
          icon={ChartPieSlice}
          iconColorClassName="bg-blue-500"
          title="Uso de almacenamiento"
          subtitle={
            totalFiles > 0
              ? `${totalFiles} ${totalFiles === 1 ? "archivo" : "archivos"} en ${storageUsage.length} ${storageUsage.length === 1 ? "materia" : "materias"}`
              : "Sin descargas guardadas"
          }
          value={formatStorageBytes(totalStorageBytes)}
        />
      </SettingsGroup>

      <SettingsGroup
        title="Sincronización y descargas"
        footer={
          lastSyncedLabel
            ? `Última sincronización: ${lastSyncedLabel}`
            : "Los archivos descargados quedan disponibles sin conexión en este dispositivo."
        }
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3.5">
          <div className="min-w-0 space-y-0.5">
            <span
              id="offline-sync-label"
              className="block text-sm font-semibold text-[var(--text-primary)]"
            >
              Sincronización offline
            </span>
            <p className="text-xs text-[var(--text-secondary)]">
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
                : "border-[var(--surface-border)] bg-[var(--surface-elevated)]"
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

        <div className="flex items-center justify-between gap-3 px-4 py-3.5">
          <div className="min-w-0 space-y-0.5">
            <span
              id="offline-sync-cellular-label"
              className="block text-sm font-semibold text-[var(--text-primary)]"
            >
              Sincronización automática con datos móviles
            </span>
            <p className="text-xs text-[var(--text-secondary)]">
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
                : "border-[var(--surface-border)] bg-[var(--surface-elevated)]"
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

        <div className="flex items-center justify-between gap-3 px-4 py-3.5">
          <div className="min-w-0">
            <label
              htmlFor="auto-download-limit-input"
              className="block text-sm font-semibold text-[var(--text-primary)]"
            >
              Límite de descarga automática (MB)
            </label>
            <p className="text-xs text-[var(--text-secondary)]">
              Archivos mayores se descargan solo bajo demanda.
            </p>
          </div>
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
            className="w-20 shrink-0 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-right text-sm font-semibold text-[var(--text-primary)] disabled:opacity-60"
          />
        </div>

        <div className="px-4 py-3">
          <button
            type="button"
            disabled={syncing || !offlineSyncEnabled}
            onClick={() => {
              void handleSyncNow();
            }}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
          >
            <ArrowsClockwise
              weight="bold"
              aria-hidden="true"
              className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
            />
            <span>{syncing ? "Sincronizando..." : "Sincronizar ahora"}</span>
          </button>
        </div>
      </SettingsGroup>
    </div>
  );
}
