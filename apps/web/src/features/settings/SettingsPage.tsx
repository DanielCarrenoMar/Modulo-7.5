import { isActiveCustomEvent } from "@modulo7/shared";
import { PageLayout } from "../../app/layout/PageLayout.tsx";
import {
  Bell,
  CellSignalFull,
  Clock,
  CloudArrowUp,
  CloudCheck,
  Confetti,
  HardDrives,
  Info,
  Palette,
  PlugsConnected,
  ShieldCheck,
  Sparkle,
} from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useAiProviderConfig } from "../../lib/domain/aiConfig.ts";
import { AI_PROVIDER_CATALOG, getReasoningEffortLabel } from "../../lib/domain/aiModels.ts";
import { useGoogleSession } from "../../lib/auth/googleSession.ts";
import {
  getReadyGraderIntegrations,
  useGraderIntegrations,
  useGraderSyncConfig,
} from "../../lib/external/grader/graderService.ts";
import { GraderLogo } from "../../component/GraderLogo.tsx";
import { useMcpBridgeConfig } from "../../lib/mcp/mcpBridge.ts";
import { SCHEDULE_QUERY_KEY, syncScheduleWithWorker } from "../schedule/scheduleSync.ts";
import { useScheduleData } from "../schedule/scheduleService.ts";
import { setDeletedCalendarEventUidsCache, useStorageUsage } from "./settingsService.ts";
import {
  deleteServerSyncOnWorker,
  getServerSyncStatusFromWorker,
  subscribePushOnWorker,
} from "../../lib/platform/pushApi.ts";
import {
  useIsCellularConnection,
  useIsNetworkTypeSupported,
  useLastSyncedAt,
} from "../../lib/platform/connectivity.ts";
import { setStoredFeedToken, usePat } from "../../lib/auth/canvasSession.ts";
import {
  getLocalPushPreferences,
  getSyncedPreferencesPayload,
  resetLocalPushPreferences,
  saveLocalPushPreferences,
} from "../../lib/ui/preferences/preferencesService.ts";
import {
  setStoredOfflineSyncOnCellular,
  setStoredServerSyncEnabled,
  useOfflineSyncEnabled,
  useOfflineSyncOnCellular,
  useServerSyncEnabled,
} from "../../lib/ui/preferences/preferencesStore.ts";
import { toast } from "../../lib/ui/toast/toastStore.ts";
import { localCalendarRepository } from "../../lib/sync/localCalendarRepository.ts";
import { cancelInFlightAutoOfflineSync } from "../../lib/sync/syncState.ts";
import { Card } from "../../component/Card.tsx";
import {
  formatStorageBytes,
  SettingsGroup,
  SettingsIconBadge,
  SettingsNavRow,
} from "./component/SettingsShared.tsx";

const SHARED_DATA_ITEMS = [
  "Tu identificador de usuario de Módulo 7 (user_id). Por defecto no se guarda tu token personal.",
  "Marca de última conexión (last_seen_at), actualizada como máximo cada 24h.",
  "Última lectura de novedades (last_seen_activity_at) para sincronizar no leídos entre dispositivos.",
  "Eventos personalizados del calendario y colores de materias si activas el feed suscribible (.ics).",
  "Lista de eventos del calendario eliminados para mantenerlos ocultos entre sesiones.",
  "Bloques y metadatos del horario PDF importado para sincronizarlos entre tus dispositivos.",
  "Preferencias de alertas y suscripción Web Push si activas notificaciones o recordatorios.",
  "Tu token personal cifrado (AES-256-GCM) y el estado de calificaciones/archivos de tus cursos favoritos únicamente si activas las notificaciones de calificaciones o de archivos (se borran al desactivarlas).",
] as const;

function formatSettingsDateTime(isoTimestamp: string | null): string | undefined {
  if (!isoTimestamp) {
    return undefined;
  }
  const parsed = Date.parse(isoTimestamp);
  if (Number.isNaN(parsed)) {
    return undefined;
  }
  return (Reflect.construct(Date, [parsed]) as Date).toLocaleString("es-VE", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

function isWrappedEntryVisible(date: Date = Reflect.construct(Date, []) as Date): boolean {
  const month = date.getMonth();
  return month === 0 || month === 6;
}

export function SettingsPage() {
  const isWrappedVisible = isWrappedEntryVisible();
  const navigate = useNavigate();
  const token = usePat() ?? "";
  const queryClient = useQueryClient();
  const offlineSyncEnabled = useOfflineSyncEnabled();
  const offlineSyncOnCellular = useOfflineSyncOnCellular();
  const isCellular = useIsCellularConnection();
  const isNetworkTypeSupported = useIsNetworkTypeSupported();
  const serverSyncEnabled = useServerSyncEnabled();
  const lastSyncedAt = useLastSyncedAt();
  const aiProviderConfig = useAiProviderConfig();
  const googleDriveSession = useGoogleSession();
  const graderIntegrations = useGraderIntegrations();
  const graderReadyIntegrations = getReadyGraderIntegrations(graderIntegrations);
  const graderSyncConfig = useGraderSyncConfig();
  const isGoogleActive = googleDriveSession !== null;
  const hasGraderSyncEnabled =
    graderSyncConfig.syncCoursesEnabled || graderSyncConfig.syncEvaluationsEnabled;
  const graderStatusValue = !isGoogleActive
    ? "Inactiva"
    : graderReadyIntegrations.length > 0
      ? `${graderReadyIntegrations.length} lista${graderReadyIntegrations.length > 1 ? "s" : ""}`
      : graderIntegrations.length > 0
        ? "Incompleta"
        : "Sin configurar";
  const graderSubtitle = !isGoogleActive
    ? "Requiere cuenta de Google iniciada"
    : graderReadyIntegrations.length > 0
      ? `${hasGraderSyncEnabled ? "Sincronizando" : "Listas"}: ${graderReadyIntegrations.map((item) => item.label).join(", ")}`
      : graderIntegrations.length > 0
        ? "Faltan archivos por seleccionar"
        : "Agrega los 3 JSON de Grader";
  const mcpBridgeConfig = useMcpBridgeConfig();

  const [serverUpdatedAt, setServerUpdatedAt] = useState<string | null>(null);
  const [isSubmittingServerSync, setIsSubmittingServerSync] = useState(false);
  const [showConsentModal, setShowConsentModal] = useState(false);
  const [showDisableModal, setShowDisableModal] = useState(false);

  useEffect(() => {
    if (!token) {
      return;
    }

    let cancelled = false;
    void getServerSyncStatusFromWorker(token)
      .then((response) => {
        if (cancelled) {
          return;
        }
        setServerUpdatedAt(response.updatedAt ?? null);
        setStoredServerSyncEnabled(response.enabled);
        if (response.enabled) {
          void saveLocalPushPreferences(response.preferences);
          setStoredFeedToken(response.preferences.calendarFeedEnabled ? response.feedToken : null);
        }
      })
      .catch(() => {
        // Keep local state usable offline.
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  async function refreshStatusFromServer() {
    if (!token) {
      return;
    }
    const refreshed = await getServerSyncStatusFromWorker(token);
    setServerUpdatedAt(refreshed.updatedAt ?? null);
    setStoredServerSyncEnabled(refreshed.enabled);
  }

  async function handleConfirmEnableServerSync() {
    if (!token || isSubmittingServerSync) {
      return;
    }
    setIsSubmittingServerSync(true);
    try {
      const [localCalendar, pushSnapshot] = await Promise.all([
        localCalendarRepository.getSnapshot(),
        getLocalPushPreferences(),
      ]);
      const customEvents = localCalendar.customEvents.filter(isActiveCustomEvent);
      const deletedEventUids = localCalendar.deletedEventUids;
      const preferences = pushSnapshot.preferences;
      const response = await subscribePushOnWorker(token, {
        subscription: null,
        preferences,
        customEvents: preferences.calendarFeedEnabled ? customEvents : undefined,
        deletedEventUids,
        globalState: getSyncedPreferencesPayload(),
      });

      if (Array.isArray(response.deletedEventUids)) {
        const merged = await localCalendarRepository.saveChanges({
          deletedEventUids: response.deletedEventUids,
        });
        setDeletedCalendarEventUidsCache(merged.deletedEventUids);
      }

      setStoredServerSyncEnabled(true);
      if (response.preferences) {
        await saveLocalPushPreferences(response.preferences);
      }
      if (response.preferences?.calendarFeedEnabled && response.feedToken) {
        setStoredFeedToken(response.feedToken);
      }
      setShowConsentModal(false);
      void syncScheduleWithWorker(token, { serverSyncEnabled: true }).then((snapshot) => {
        queryClient.setQueryData(SCHEDULE_QUERY_KEY, snapshot);
      });
      await refreshStatusFromServer();
    } catch {
      toast.error("No se pudo activar la sincronización con el servidor privado.");
    } finally {
      setIsSubmittingServerSync(false);
    }
  }

  async function handleConfirmDisableServerSync() {
    if (!token || isSubmittingServerSync) {
      return;
    }
    setIsSubmittingServerSync(true);
    try {
      await deleteServerSyncOnWorker(token);
      setStoredServerSyncEnabled(false);
      setStoredFeedToken(null);
      await resetLocalPushPreferences();
      setServerUpdatedAt(null);
      setShowDisableModal(false);
    } catch {
      toast.error("No se pudieron eliminar los registros del servidor.");
    } finally {
      setIsSubmittingServerSync(false);
    }
  }

  function handleToggleCellularSync() {
    if (!isNetworkTypeSupported) {
      return;
    }
    const nextEnabled = !offlineSyncOnCellular;
    setStoredOfflineSyncOnCellular(nextEnabled);
    if (!nextEnabled && isCellular) {
      cancelInFlightAutoOfflineSync();
    }
  }

  function handleToggleServerSync() {
    if (isSubmittingServerSync) {
      return;
    }
    if (!serverSyncEnabled) {
      setShowConsentModal(true);
      return;
    }
    setShowDisableModal(true);
  }

  const storageUsageQuery = useStorageUsage();
  const scheduleQuery = useScheduleData();
  const courseStorageUsage = storageUsageQuery.data?.courses ?? [];
  const cachedRequestsBytes = storageUsageQuery.data?.cachedRequests.totalBytes ?? 0;
  const totalStorageBytes =
    courseStorageUsage.reduce((acc, item) => acc + item.totalBytes, 0) + cachedRequestsBytes;

  const formattedLocalSync = formatSettingsDateTime(lastSyncedAt);
  const localStorageSubtitle =
    offlineSyncEnabled && formattedLocalSync ? formattedLocalSync : undefined;
  const serverStorageSubtitle = serverSyncEnabled
    ? formatSettingsDateTime(serverUpdatedAt)
    : undefined;

  return (
    <PageLayout title="Ajustes" contentWidth="narrow">
      <div className="space-y-4">
      <SettingsGroup title="Preferencias">
        <SettingsNavRow
          to="/settings/appearance"
          icon={Palette}
          iconColorClassName="bg-violet-500"
          title="Apariencia"
        />
        <SettingsNavRow
          to="/settings/notifications"
          icon={Bell}
          iconColorClassName="bg-amber-500"
          title="Notificaciones y calendario"
        />
        <SettingsNavRow
          to="/settings/schedule"
          icon={Clock}
          iconColorClassName="bg-cyan-500"
          title="Horario"
          value={scheduleQuery.data?.meta ? "Importado" : "Sin importar"}
        />
      </SettingsGroup>

      <SettingsGroup title="Almacenamiento y sincronización">
        <SettingsNavRow
          to="/settings/storage"
          icon={HardDrives}
          iconColorClassName="bg-emerald-500"
          title="Almacenamiento local"
          subtitle={localStorageSubtitle}
          value={formatStorageBytes(totalStorageBytes)}
        />
        <div className="flex items-center gap-3.5 px-4 py-3">
          <SettingsIconBadge icon={CloudCheck} colorClassName="bg-indigo-500" />
          <label htmlFor="server-sync-switch" className="min-w-0 flex-1 cursor-pointer">
            <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">
              Almacenamiento remoto
            </span>
            {serverStorageSubtitle ? (
              <span className="block truncate text-xs text-[var(--text-secondary)]">
                {serverStorageSubtitle}
              </span>
            ) : null}
          </label>
          <button
            id="server-sync-switch"
            type="button"
            role="switch"
            aria-checked={serverSyncEnabled}
            aria-label="Almacenamiento remoto"
            disabled={isSubmittingServerSync}
            onClick={handleToggleServerSync}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition disabled:opacity-60 ${
              serverSyncEnabled ? "bg-[var(--brand-primary)]" : "bg-[var(--surface-border)]"
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                serverSyncEnabled ? "translate-x-5" : "translate-x-0.5"
              }`}
            />
          </button>
        </div>
        <div className="flex items-center gap-3.5 px-4 py-3">
          <SettingsIconBadge icon={CellSignalFull} colorClassName="bg-teal-500" />
          <label
            htmlFor="cellular-sync-switch"
            className={`min-w-0 flex-1 ${isNetworkTypeSupported ? "cursor-pointer" : "cursor-default"}`}
          >
            <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">
              Usar datos
            </span>
            {!isNetworkTypeSupported ? (
              <span className="block text-xs text-[var(--text-secondary)]">
                Este navegador no soporta esta opción.
              </span>
            ) : null}
          </label>
          <button
            id="cellular-sync-switch"
            type="button"
            role="switch"
            aria-checked={offlineSyncOnCellular}
            aria-label="Usar datos"
            disabled={!isNetworkTypeSupported}
            onClick={handleToggleCellularSync}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${
              offlineSyncOnCellular ? "bg-[var(--brand-primary)]" : "bg-[var(--surface-border)]"
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                offlineSyncOnCellular ? "translate-x-5" : "translate-x-0.5"
              }`}
            />
          </button>
        </div>
      </SettingsGroup>

      <SettingsGroup title="Extras">
        {isWrappedVisible ? (
          <div className="flex items-center gap-3.5 px-4 py-3">
            <SettingsIconBadge
              icon={Confetti}
              colorClassName="bg-gradient-to-br from-amber-500 via-pink-500 to-violet-600"
            />
            <div className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">
                Wrapped anual
              </span>
              <span className="block truncate text-xs text-[var(--text-secondary)]">
                Resumen de tu último año en Canvas
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                void navigate("/settings/wrapped");
              }}
              className="shrink-0 cursor-pointer rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] shadow-xs transition hover:bg-[var(--brand-primary-hover)] active:scale-95"
            >
              Ver Wrapped
            </button>
          </div>
        ) : null}
        <SettingsNavRow
          to="/settings/google-drive"
          icon={CloudArrowUp}
          iconColorClassName="bg-blue-500"
          title="Servicios de Google"
          subtitle={googleDriveSession?.email || undefined}
        />
        <SettingsNavRow
          to="/settings/grader"
          customIcon={<GraderLogo className="h-6 w-6" />}
          iconColorClassName="bg-[#8B23CC]"
          title="Grader"
          subtitle={graderSubtitle}
          value={graderStatusValue}
        />
        <div className="hidden md:block">
          <SettingsNavRow
            to="/settings/mcp"
            icon={PlugsConnected}
            iconColorClassName="bg-violet-500"
            title="MCP Local"
            subtitle={mcpBridgeConfig.enabled ? mcpBridgeConfig.url : undefined}
            value={mcpBridgeConfig.enabled ? "Activo" : "Inactivo"}
          />
        </div>
        <SettingsNavRow
          to="/settings/ai"
          icon={Sparkle}
          iconColorClassName="bg-fuchsia-500"
          title="Enriquecer herramientas con IA"
          subtitle={
            aiProviderConfig
              ? aiProviderConfig.reasoningEffort
                ? `${aiProviderConfig.model} · Esfuerzo: ${getReasoningEffortLabel(aiProviderConfig.reasoningEffort)}`
                : aiProviderConfig.model
              : undefined
          }
          value={
            aiProviderConfig
              ? AI_PROVIDER_CATALOG[aiProviderConfig.provider].label
              : "Sin configurar"
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Cuenta">
        <SettingsNavRow
          to="/settings/privacy"
          icon={ShieldCheck}
          iconColorClassName="bg-rose-500"
          title="Sesión y privacidad"
        />
      </SettingsGroup>

      <SettingsGroup title="Información">
        <SettingsNavRow
          to="/settings/about"
          icon={Info}
          iconColorClassName="bg-sky-500"
          title="Acerca de la app"
          subtitle="v1.0.0"
        />
      </SettingsGroup>

      {showConsentModal ? (
        <dialog
          open
          aria-modal="true"
          aria-labelledby="server-sync-consent-title"
          className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
        >
          <Card className="w-full max-w-md space-y-4">
            <div className="space-y-1.5">
              <h2
                id="server-sync-consent-title"
                className="text-lg font-bold text-[var(--text-primary)]"
              >
                Activar sincronización con servidor privado
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Para sincronizar entre dispositivos, habilitar notificaciones y generar tu feed
                .ics, el servidor privado almacenará los siguientes datos:
              </p>
            </div>

            <ul className="list-disc space-y-1.5 pl-5 text-xs text-[var(--text-primary)]">
              {SHARED_DATA_ITEMS.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--surface-border)]/70 pt-3">
              <button
                type="button"
                disabled={isSubmittingServerSync}
                onClick={() => {
                  setShowConsentModal(false);
                }}
                className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSubmittingServerSync}
                onClick={() => {
                  void handleConfirmEnableServerSync();
                }}
                className="rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
              >
                {isSubmittingServerSync ? "Activando..." : "Aceptar y activar"}
              </button>
            </div>
          </Card>
        </dialog>
      ) : null}

      {showDisableModal ? (
        <dialog
          open
          aria-modal="true"
          aria-labelledby="server-sync-disable-title"
          className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
        >
          <Card className="w-full max-w-md space-y-4">
            <div className="space-y-1.5">
              <h2
                id="server-sync-disable-title"
                className="text-lg font-bold text-[var(--text-primary)]"
              >
                Desactivar almacenamiento remoto
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Si desactivas el almacenamiento remoto, se borrarán permanentemente todos los datos
                de tu usuario almacenados en el servidor (identificador user_id, marcas de
                actividad, eventos personalizados sincronizados, eventos eliminados, horario
                importado, colores de materias, preferencias de notificaciones, feed .ics y, si los
                habías activado, tu token cifrado y estados de calificaciones/archivos).
              </p>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Tus datos guardados localmente en este dispositivo no se verán afectados.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--surface-border)]/70 pt-3">
              <button
                type="button"
                disabled={isSubmittingServerSync}
                onClick={() => {
                  setShowDisableModal(false);
                }}
                className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSubmittingServerSync}
                onClick={() => {
                  void handleConfirmDisableServerSync();
                }}
                className="rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
              >
                {isSubmittingServerSync ? "Eliminando..." : "Desactivar y borrar datos"}
              </button>
            </div>
          </Card>
        </dialog>
      ) : null}
    </div>
    </PageLayout>
  );
}
