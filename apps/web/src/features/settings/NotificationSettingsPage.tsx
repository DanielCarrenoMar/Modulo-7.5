import type { PushPreferences } from "@modulo7/shared";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  detectCalendarPlatform,
  resolveCalendarFeedAction,
  selectCalendarFeedStrategy,
} from "../calendar/calendarIntegrationStrategy.ts";
import {
  buildWebcalFeedUrl,
  getNotificationPermissionState,
  getPushPreferencesFromWorker,
  hasActivePushSubscription,
  isStandalonePwa,
  obtainWebPushSubscription,
  showLocalNotification,
  subscribePushOnWorker,
  syncCalendarEventsOnWorker,
  updatePushPreferencesOnWorker,
  type NotificationPermissionState,
} from "../../lib/push/pushApi.ts";
import {
  getDeletedCalendarEventUids,
  getStoredCustomEvents,
  mergeDeletedCalendarEventUids,
} from "../../lib/storage/db.ts";
import {
  getStoredFeedToken,
  getStoredPushPreferences,
  setStoredFeedToken,
  setStoredPushPreferences,
  setStoredServerSyncEnabled,
  useFeedToken,
  usePat,
  usePushPreferences,
  useServerSyncEnabled,
} from "../../lib/storage/preferences.ts";
import { toast } from "../../lib/toast/toastStore.ts";
import { Card } from "../../ui/Card.tsx";
import { NotificationPermissionGuide } from "./component/NotificationPermissionGuide.tsx";
import { SettingsGroup } from "./component/SettingsShared.tsx";

const REMINDER_WINDOWS = [
  { hours: 24, label: "24h antes" },
  { hours: 6, label: "6h antes" },
  { hours: 2, label: "2h antes" },
] as const;

interface SwitchRowProps {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}

function SwitchRow({ id, label, description, checked, onToggle }: SwitchRowProps) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3.5">
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="block text-sm font-semibold text-[var(--text-primary)]">
          {label}
        </label>
        <p className="text-xs text-[var(--text-secondary)]">{description}</p>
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
  const platform = detectCalendarPlatform();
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

    void getPushPreferencesFromWorker(token)
      .then((response) => {
        if (cancelled || hasLocalEditRef.current) {
          return;
        }
        if (typeof response.enabled === "boolean") {
          setStoredServerSyncEnabled(response.enabled);
        }
        if (response.preferences) {
          setStoredPushPreferences(response.preferences);
        }
        if (response.preferences?.calendarFeedEnabled && response.feedToken) {
          setStoredFeedToken(response.feedToken);
        } else if (response.preferences && !response.preferences.calendarFeedEnabled) {
          setStoredFeedToken(null);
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
        const [customEvents, deletedEventUids] = await Promise.all([
          getStoredCustomEvents(),
          getDeletedCalendarEventUids(),
        ]);
        response = await subscribePushOnWorker(token, {
          subscription,
          preferences: next,
          customEvents: next.calendarFeedEnabled ? customEvents : undefined,
          deletedEventUids,
        });
        if (Array.isArray(response.deletedEventUids)) {
          await mergeDeletedCalendarEventUids(response.deletedEventUids);
        }
        if (options?.needsPushSubscription && subscription) {
          setHasSubscribedPush(true);
        }
        if (next.calendarFeedEnabled && (customEvents.length > 0 || deletedEventUids.length > 0)) {
          await syncCalendarEventsOnWorker(token, {
            customEvents,
            deletedEventUids,
          });
        }
      } else {
        response = await updatePushPreferencesOnWorker(token, next);
        if (options?.syncCalendarEvents && next.calendarFeedEnabled) {
          const [customEvents, deletedEventUids] = await Promise.all([
            getStoredCustomEvents(),
            getDeletedCalendarEventUids(),
          ]);
          const syncResponse = await syncCalendarEventsOnWorker(token, {
            customEvents,
            deletedEventUids,
          });
          if (Array.isArray(syncResponse.deletedEventUids)) {
            await mergeDeletedCalendarEventUids(syncResponse.deletedEventUids);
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
        setStoredPushPreferences(options.rollback.preferences);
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
    <div className="space-y-4">
      <SettingsGroup
        title="Notificaciones Push"
        footer="Todas las alertas requieren tener activa la sincronización con servidor privado. Puedes activarla o desactivarla desde Ajustes > Almacenamiento remoto."
      >
        <SwitchRow
          id="push-grades-switch"
          label="Notificaciones de calificaciones (Push)"
          description="Alerta en segundo plano cuando se publiquen notas en base 20"
          checked={preferences.gradeNotificationsEnabled}
          onToggle={handleToggleGrades}
        />
        <SwitchRow
          id="push-messages-switch"
          label="Notificaciones de mensajes (Chat)"
          description="Alerta cuando recibas nuevos mensajes en el chat"
          checked={Boolean(preferences.messageNotificationsEnabled)}
          onToggle={handleToggleMessages}
        />
        <SwitchRow
          id="push-reminders-switch"
          label="Recordatorios de entrega"
          description="Recibe avisos antes de la fecha límite de tus entregas"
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
        <NotificationPermissionGuide
          permissionState={permissionState}
          platform={platform}
          isStandalone={isStandalone}
          hasActiveDeviceSubscription={
            permissionState === "granted" ? hasActiveDeviceSubscription : false
          }
          pushFeaturesEnabled={
            preferences.gradeNotificationsEnabled ||
            preferences.remindersEnabled ||
            Boolean(preferences.messageNotificationsEnabled)
          }
          onRequestPermission={handleRequestPermission}
          onTestNotification={handleTestNotification}
        />
      </SettingsGroup>

      <SettingsGroup
        title="Calendario suscribible"
        footer="Sincroniza entregas de Módulo 7 y evaluaciones con tu calendario externo."
      >
        <SwitchRow
          id="calendar-feed-switch"
          label="Feed de calendario suscribible (.ics)"
          description="Genera un enlace privado compatible con Google Calendar y Apple Calendar"
          checked={preferences.calendarFeedEnabled}
          onToggle={handleToggleCalendarFeed}
        />
        {feedAction ? (
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Suscripción al calendario
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Abre tu calendario para sincronizar entregas automáticamente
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
  );
}
