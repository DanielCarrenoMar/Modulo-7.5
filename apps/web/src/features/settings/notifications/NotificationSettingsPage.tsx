import { isActiveCustomEvent, type PushPreferences } from "@modulo7/shared";
import { PageLayout } from "../../../app/layout/PageLayout.tsx";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  resolveCalendarFeedAction,
  selectCalendarFeedStrategy,
} from "../../../lib/domain/calendarIntegrationStrategy.ts";
import { detectDevicePlatform } from "../../../lib/platform/deviceService.ts";
import {
  buildWebcalFeedUrl,
  getNotificationPermissionState,
  hasActivePushSubscription,
  isStandalonePwa,
  obtainWebPushSubscription,
  showLocalNotification,
  subscribePushOnWorker,
  type NotificationPermissionState,
} from "../../../lib/platform/pushApi.ts";
import {
  getStoredFeedToken,
  setStoredFeedToken,
  useFeedToken,
  usePat,
} from "../../../lib/auth/canvasSession.ts";
import {
  getStoredPushPreferences,
  setStoredPushPreferences,
  usePushPreferences,
  useServerSyncEnabled,
} from "../../../lib/ui/preferences/preferencesStore.ts";
import {
  saveLocalPushPreferences,
  saveRemotePushPreferences,
  syncPushPreferencesFromWorker,
} from "../../../lib/ui/preferences/preferencesService.ts";
import { localCalendarRepository } from "../../../lib/sync/localCalendarRepository.ts";
import { remoteCalendarRepository } from "../../../lib/sync/remoteCalendarRepository.ts";
import { toast } from "../../../lib/ui/toast/toastStore.ts";
import { Card } from "../../../component/Card.tsx";
import { NotificationPermissionGuide } from "./component/NotificationPermissionGuide.tsx";
import { SettingsGroup } from "../component/SettingsShared.tsx";

const REMINDER_WINDOWS = [
  { hours: 168, label: "7 días antes" },
  { hours: 72, label: "3 días antes" },
  { hours: 24, label: "1 día antes" },
] as const;

interface SwitchRowProps {
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  indented?: boolean;
  onToggle: () => void;
}

function SwitchRow({ id, label, description, checked, indented, onToggle }: SwitchRowProps) {
  return (
    <div
      className={`flex items-center justify-between gap-4 py-3.5 ${
        indented ? "pl-8 pr-4" : "px-4"
      }`}
    >
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="block text-sm font-semibold text-[var(--text-primary)]">
          {label}
        </label>
        {description ? <p className="text-xs text-[var(--text-secondary)]">{description}</p> : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={onToggle}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition ${
          checked ? "bg-[var(--brand-primary)]" : "bg-[var(--surface-border)]"
        }`}
      >
        <span
          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
            checked ? "translate-x-5" : "translate-x-0.5"
          }`}
        />
      </button>
    </div>
  );
}

export function NotificationSettingsPage() {
  const navigate = useNavigate();
  const token = usePat() ?? "";
  const preferences = usePushPreferences();
  const feedToken = useFeedToken();
  const serverSyncEnabled = useServerSyncEnabled();
  const [hasSubscribedPush, setHasSubscribedPush] = useState(false);
  const [hasActiveDeviceSubscription, setHasActiveDeviceSubscription] = useState<boolean | null>(
    null,
  );
  const [permissionState, setPermissionState] = useState<NotificationPermissionState>(() =>
    getNotificationPermissionState(),
  );
  const [showServerSyncRequiredModal, setShowServerSyncRequiredModal] = useState(false);
  const hasLocalEditRef = useRef(false);
  const platform = detectDevicePlatform();
  const isStandalone = isStandalonePwa();

  useEffect(() => {
    if (permissionState !== "granted") {
      return;
    }
    let cancelled = false;
    void hasActivePushSubscription().then((active) => {
      if (!cancelled) {
        setHasActiveDeviceSubscription(active);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [permissionState]);

  useEffect(() => {
    if (!token) {
      return;
    }

    let cancelled = false;
    hasLocalEditRef.current = false;

    void syncPushPreferencesFromWorker()
      .then((response) => {
        if (cancelled || hasLocalEditRef.current) {
          return;
        }
        if (typeof response.subscribed === "boolean") {
          setHasSubscribedPush(response.subscribed);
        }
      })
      .catch(() => {
        // Background sync fails silently so local settings remain usable offline.
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  async function syncPreferencesToWorker(
    next: PushPreferences,
    options?: {
      needsPushSubscription?: boolean;
      syncCalendarEvents?: boolean;
      rollback?: { preferences: PushPreferences; feedToken: string | null };
    },
  ) {
    if (!token) {
      return;
    }
    hasLocalEditRef.current = true;

    try {
      let response;
      if (
        options?.needsPushSubscription ||
        (!hasSubscribedPush && next.calendarFeedEnabled && !getStoredFeedToken())
      ) {
        const subscription = options?.needsPushSubscription
          ? await obtainWebPushSubscription()
          : null;
        if (options?.needsPushSubscription) {
          const nextPermission = getNotificationPermissionState();
          setPermissionState(nextPermission);
          if (!subscription) {
            if (nextPermission === "denied") {
              toast.error(
                "El permiso de notificaciones está bloqueado. Habilítalo en los ajustes del navegador o de Android.",
              );
            } else if (nextPermission === "unsupported") {
              toast.error("Este navegador no soporta notificaciones push.");
            }
          }
        }
        const localCalendar = await localCalendarRepository.getSnapshot();
        const customEvents = localCalendar.customEvents.filter(isActiveCustomEvent);
        const deletedEventUids = localCalendar.deletedEventUids;
        response = await subscribePushOnWorker(token, {
          subscription,
          preferences: next,
          customEvents: next.calendarFeedEnabled ? customEvents : undefined,
          deletedEventUids,
        });
        if (Array.isArray(response.deletedEventUids)) {
          await localCalendarRepository.saveChanges({
            deletedEventUids: response.deletedEventUids,
          });
        }
        if (options?.needsPushSubscription && subscription) {
          setHasSubscribedPush(true);
        }
        if (next.calendarFeedEnabled && (customEvents.length > 0 || deletedEventUids.length > 0)) {
          await remoteCalendarRepository.saveChanges({
            customEvents,
            deletedEventUids,
          });
        }
      } else {
        response = await saveRemotePushPreferences(next);
        if (options?.syncCalendarEvents && next.calendarFeedEnabled) {
          const localCalendar = await localCalendarRepository.getSnapshot();
          const customEvents = localCalendar.customEvents.filter(isActiveCustomEvent);
          const deletedEventUids = localCalendar.deletedEventUids;
          const syncResponse = await remoteCalendarRepository.saveChanges({
            customEvents,
            deletedEventUids,
          });
          if (syncResponse.deletedEventUids.length > 0) {
            await localCalendarRepository.saveChanges({
              deletedEventUids: syncResponse.deletedEventUids,
            });
          }
        }
      }

      if (next.calendarFeedEnabled && response.feedToken) {
        setStoredFeedToken(response.feedToken);
      } else if (!next.calendarFeedEnabled) {
        setStoredFeedToken(null);
      }
    } catch {
      if (options?.rollback) {
        void saveLocalPushPreferences(options.rollback.preferences);
        setStoredFeedToken(options.rollback.feedToken);
      }
      toast.error("No se pudo sincronizar la configuración con el servidor.");
    }
  }

  function ensureServerSyncEnabled(nextEnabled: boolean): boolean {
    if (nextEnabled && !serverSyncEnabled) {
      setShowServerSyncRequiredModal(true);
      return false;
    }
    return true;
  }

  function handleToggleGrades() {
    const previous = getStoredPushPreferences();
    const nextEnabled = !previous.gradeNotificationsEnabled;
    if (!ensureServerSyncEnabled(nextEnabled)) {
      return;
    }
    const next: PushPreferences = {
      ...previous,
      gradeNotificationsEnabled: nextEnabled,
    };
    setStoredPushPreferences(next);
    void syncPreferencesToWorker(next, {
      needsPushSubscription: nextEnabled && !hasSubscribedPush,
    });
  }

  function handleToggleAssignments() {
    const previous = getStoredPushPreferences();
    const nextEnabled = !previous.assignmentNotificationsEnabled;
    if (!ensureServerSyncEnabled(nextEnabled)) {
      return;
    }
    const next: PushPreferences = {
      ...previous,
      assignmentNotificationsEnabled: nextEnabled,
    };
    setStoredPushPreferences(next);
    void syncPreferencesToWorker(next, {
      needsPushSubscription: nextEnabled && !hasSubscribedPush,
    });
  }

  function handleToggleFiles() {
    const previous = getStoredPushPreferences();
    const nextEnabled = !previous.fileNotificationsEnabled;
    if (!ensureServerSyncEnabled(nextEnabled)) {
      return;
    }
    const next: PushPreferences = {
      ...previous,
      fileNotificationsEnabled: nextEnabled,
    };
    setStoredPushPreferences(next);
    void syncPreferencesToWorker(next, {
      needsPushSubscription: nextEnabled && !hasSubscribedPush,
    });
  }

  function handleToggleReminders() {
    const previous = getStoredPushPreferences();
    const nextEnabled = !previous.remindersEnabled;
    if (!ensureServerSyncEnabled(nextEnabled)) {
      return;
    }
    const next: PushPreferences = {
      ...previous,
      remindersEnabled: nextEnabled,
    };
    setStoredPushPreferences(next);
    void syncPreferencesToWorker(next, {
      needsPushSubscription: nextEnabled && !hasSubscribedPush,
    });
  }

  function handleToggleMessages() {
    const previous = getStoredPushPreferences();
    const nextEnabled = !previous.messageNotificationsEnabled;
    if (!ensureServerSyncEnabled(nextEnabled)) {
      return;
    }
    const next: PushPreferences = {
      ...previous,
      messageNotificationsEnabled: nextEnabled,
    };
    setStoredPushPreferences(next);
    void syncPreferencesToWorker(next, {
      needsPushSubscription: nextEnabled && !hasSubscribedPush,
    });
  }

  function handleToggleWindow(hours: number) {
    const previous = getStoredPushPreferences();
    const exists = previous.reminderWindowsHours.includes(hours);
    const nextWindows = exists
      ? previous.reminderWindowsHours.filter((value) => value !== hours)
      : [...previous.reminderWindowsHours, hours].sort((a, b) => b - a);
    const next: PushPreferences = {
      ...previous,
      reminderWindowsHours: nextWindows,
    };
    setStoredPushPreferences(next);
    void syncPreferencesToWorker(next);
  }

  function handleToggleCalendarFeed() {
    const previous = getStoredPushPreferences();
    const previousFeedToken = getStoredFeedToken();
    const nextEnabled = !previous.calendarFeedEnabled;
    if (!ensureServerSyncEnabled(nextEnabled)) {
      return;
    }
    const next: PushPreferences = {
      ...previous,
      calendarFeedEnabled: nextEnabled,
    };
    setStoredPushPreferences(next);
    if (!nextEnabled) {
      setStoredFeedToken(null);
    }
    void syncPreferencesToWorker(next, {
      syncCalendarEvents: nextEnabled,
      rollback: { preferences: previous, feedToken: previousFeedToken },
    });
  }

  async function handleRequestPermission() {
    if (typeof window !== "undefined" && "Notification" in window && window.Notification) {
      if (window.Notification.permission === "default") {
        await window.Notification.requestPermission();
      }
    }
    const nextPermission = getNotificationPermissionState();
    setPermissionState(nextPermission);
    if (nextPermission === "denied") {
      toast.error(
        "El permiso de notificaciones está bloqueado. Habilítalo en los ajustes del navegador o de Android.",
      );
    } else if (nextPermission === "unsupported") {
      toast.error("Este navegador no soporta la API de notificaciones.");
    }
  }

  async function handleTestNotification() {
    const shown = await showLocalNotification("Módulo 7.5", {
      body: "Las notificaciones están activas en este dispositivo.",
      tag: "modulo7-test-notification",
    });
    const nextPermission = getNotificationPermissionState();
    setPermissionState(nextPermission);
    if (!shown) {
      if (nextPermission === "denied") {
        toast.error(
          "El permiso de notificaciones está bloqueado. Habilítalo en los ajustes del navegador o de Android.",
        );
      } else if (nextPermission === "unsupported") {
        toast.error("Este navegador no soporta la API de notificaciones.");
      } else {
        toast.error("No se pudo mostrar la notificación de prueba.");
      }
    }
  }

  const webcalUrl =
    preferences.calendarFeedEnabled && feedToken ? buildWebcalFeedUrl(feedToken) : null;
  const feedAction = webcalUrl
    ? resolveCalendarFeedAction(webcalUrl, selectCalendarFeedStrategy(platform))
    : null;

  return (
    <PageLayout
      title="Notificaciones y calendario"
      isSubmodule
      backTo="/settings"
      contentWidth="narrow"
    >
      <div className="space-y-4">
      <SettingsGroup title="Notificaciones">
        <SwitchRow
          id="push-reminders-switch"
          label="Recordatorio de eventos"
          checked={preferences.remindersEnabled}
          onToggle={handleToggleReminders}
        />
        {preferences.remindersEnabled ? (
          <div className="space-y-2 px-4 py-3">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Ventanas de anticipación
            </p>
            <div className="flex flex-wrap gap-3">
              {REMINDER_WINDOWS.map((windowOption) => {
                const checked = preferences.reminderWindowsHours.includes(windowOption.hours);
                return (
                  <label
                    key={windowOption.hours}
                    className="inline-flex items-center gap-2 text-sm text-[var(--text-primary)]"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        handleToggleWindow(windowOption.hours);
                      }}
                    />
                    <span>{windowOption.label}</span>
                  </label>
                );
              })}
            </div>
          </div>
        ) : null}
        <SwitchRow
          id="push-grades-switch"
          label="Calificaciones"
          checked={preferences.gradeNotificationsEnabled}
          onToggle={handleToggleGrades}
        />
        <div>
          <div className="px-4 pt-3.5 pb-1">
            <p className="text-sm font-semibold text-[var(--text-primary)]">Cambios en módulos</p>
          </div>
          <div className="divide-y divide-[var(--surface-border)]/50">
            <SwitchRow
              id="push-assignments-switch"
              label="Tareas"
              indented
              checked={Boolean(preferences.assignmentNotificationsEnabled)}
              onToggle={handleToggleAssignments}
            />
            <SwitchRow
              id="push-files-switch"
              label="Archivos"
              indented
              checked={Boolean(preferences.fileNotificationsEnabled)}
              onToggle={handleToggleFiles}
            />
          </div>
        </div>
        <SwitchRow
          id="push-messages-switch"
          label="Notificar mensajes"
          checked={Boolean(preferences.messageNotificationsEnabled)}
          onToggle={handleToggleMessages}
        />
        <NotificationPermissionGuide
          permissionState={permissionState}
          platform={platform}
          isStandalone={isStandalone}
          hasActiveDeviceSubscription={
            permissionState === "granted" ? hasActiveDeviceSubscription : false
          }
          pushFeaturesEnabled={
            preferences.gradeNotificationsEnabled ||
            Boolean(preferences.assignmentNotificationsEnabled) ||
            Boolean(preferences.fileNotificationsEnabled) ||
            preferences.remindersEnabled ||
            Boolean(preferences.messageNotificationsEnabled)
          }
          onRequestPermission={handleRequestPermission}
          onTestNotification={handleTestNotification}
        />
      </SettingsGroup>

      <SettingsGroup title="Calendario suscribible">
        <SwitchRow
          id="calendar-feed-switch"
          label="Suscribir calendario"
          checked={preferences.calendarFeedEnabled}
          onToggle={handleToggleCalendarFeed}
        />
        {feedAction ? (
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Suscripción al calendario
              </p>
            </div>
            <a
              href={feedAction.href}
              target={feedAction.openInNewTab ? "_blank" : undefined}
              rel={feedAction.openInNewTab ? "noopener noreferrer" : undefined}
              className="inline-flex shrink-0 items-center justify-center rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
            >
              Suscribir
            </a>
          </div>
        ) : null}
      </SettingsGroup>

      {showServerSyncRequiredModal ? (
        <dialog
          open
          aria-modal="true"
          aria-labelledby="server-sync-required-title"
          className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
        >
          <Card className="w-full max-w-md space-y-4">
            <div className="space-y-1.5">
              <h2
                id="server-sync-required-title"
                className="text-lg font-bold text-[var(--text-primary)]"
              >
                Requiere almacenamiento remoto
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Para activar notificaciones push, recordatorios o el feed de calendario suscribible
                necesitas activar primero Almacenamiento remoto en Ajustes.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--surface-border)]/70 pt-3">
              <button
                type="button"
                onClick={() => {
                  setShowServerSyncRequiredModal(false);
                }}
                className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowServerSyncRequiredModal(false);
                  void navigate("/settings");
                }}
                className="rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
              >
                Ir a Ajustes
              </button>
            </div>
          </Card>
        </dialog>
      ) : null}
    </div>
    </PageLayout>
  );
}
