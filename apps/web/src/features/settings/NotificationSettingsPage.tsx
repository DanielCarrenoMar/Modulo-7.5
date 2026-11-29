import type { PushPreferences } from "@modulo7/shared";
import { useEffect, useRef, useState } from "react";
import {
  buildWebcalFeedUrl,
  getPushPreferencesFromWorker,
  obtainWebPushSubscription,
  subscribePushOnWorker,
  syncCalendarEventsOnWorker,
  updatePushPreferencesOnWorker,
} from "../../lib/push/pushApi.ts";
import { getDeletedCalendarEventUids, getStoredAiEvaluations } from "../../lib/storage/db.ts";
import {
  getStoredFeedToken,
  getStoredPushPreferences,
  setStoredFeedToken,
  setStoredPushPreferences,
  useFeedToken,
  usePat,
  usePushPreferences,
} from "../../lib/storage/preferences.ts";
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
  const token = usePat() ?? "";
  const preferences = usePushPreferences();
  const feedToken = useFeedToken();
  const [syncError, setSyncError] = useState<string | null>(null);
  const [hasSubscribedPush, setHasSubscribedPush] = useState(false);
  const hasLocalEditRef = useRef(false);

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
    previous: PushPreferences,
    next: PushPreferences,
    options?: { needsPushSubscription?: boolean; syncCalendarEvents?: boolean },
  ) {
    if (!token) {
      return;
    }
    hasLocalEditRef.current = true;
    setSyncError(null);

    const allDisabled =
      !next.gradeNotificationsEnabled && !next.remindersEnabled && !next.calendarFeedEnabled;

    try {
      if (allDisabled) {
        await updatePushPreferencesOnWorker(token, next);
        setStoredFeedToken(null);
        setHasSubscribedPush(false);
        return;
      }

      const wasAllDisabled =
        !previous.gradeNotificationsEnabled &&
        !previous.remindersEnabled &&
        !previous.calendarFeedEnabled;

      let response;
      if (
        options?.needsPushSubscription ||
        wasAllDisabled ||
        (!hasSubscribedPush && next.calendarFeedEnabled && !getStoredFeedToken())
      ) {
        const subscription = options?.needsPushSubscription
          ? await obtainWebPushSubscription()
          : null;
        const [aiEvaluations, deletedEventUids] = await Promise.all([
          getStoredAiEvaluations(),
          getDeletedCalendarEventUids(),
        ]);
        response = await subscribePushOnWorker(token, {
          subscription,
          preferences: next,
          aiEvaluations: next.calendarFeedEnabled ? aiEvaluations : undefined,
        });
        if (options?.needsPushSubscription && subscription) {
          setHasSubscribedPush(true);
        }
        if (next.calendarFeedEnabled && (aiEvaluations.length > 0 || deletedEventUids.length > 0)) {
          await syncCalendarEventsOnWorker(token, {
            aiEvaluations,
            courseColors: {},
            deletedEventUids,
          });
        }
      } else {
        response = await updatePushPreferencesOnWorker(token, next);
        if (options?.syncCalendarEvents && next.calendarFeedEnabled) {
          const [aiEvaluations, deletedEventUids] = await Promise.all([
            getStoredAiEvaluations(),
            getDeletedCalendarEventUids(),
          ]);
          await syncCalendarEventsOnWorker(token, {
            aiEvaluations,
            courseColors: {},
            deletedEventUids,
          });
        }
      }

      if (next.calendarFeedEnabled && response.feedToken) {
        setStoredFeedToken(response.feedToken);
      } else if (!next.calendarFeedEnabled) {
        setStoredFeedToken(null);
      }
    } catch {
      setSyncError("No se pudo sincronizar la configuración con el servidor.");
    }
  }

  function handleToggleGrades() {
    const previous = getStoredPushPreferences();
    const nextEnabled = !previous.gradeNotificationsEnabled;
    const next: PushPreferences = {
      ...previous,
      gradeNotificationsEnabled: nextEnabled,
    };
    setStoredPushPreferences(next);
    void syncPreferencesToWorker(previous, next, {
      needsPushSubscription: nextEnabled && !hasSubscribedPush,
    });
  }

  function handleToggleReminders() {
    const previous = getStoredPushPreferences();
    const nextEnabled = !previous.remindersEnabled;
    const next: PushPreferences = {
      ...previous,
      remindersEnabled: nextEnabled,
    };
    setStoredPushPreferences(next);
    void syncPreferencesToWorker(previous, next, {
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
    void syncPreferencesToWorker(previous, next);
  }

  function handleToggleCalendarFeed() {
    const previous = getStoredPushPreferences();
    const nextEnabled = !previous.calendarFeedEnabled;
    const next: PushPreferences = {
      ...previous,
      calendarFeedEnabled: nextEnabled,
    };
    setStoredPushPreferences(next);
    if (!nextEnabled) {
      setStoredFeedToken(null);
    }
    void syncPreferencesToWorker(previous, next, {
      syncCalendarEvents: nextEnabled,
    });
  }

  const webcalUrl =
    preferences.calendarFeedEnabled && feedToken ? buildWebcalFeedUrl(feedToken) : null;

  return (
    <div className="space-y-4">
      <SettingsGroup
        title="Notificaciones Push"
        footer="Todas las alertas son opcionales. Si desactivas las notificaciones y el feed, tus datos se eliminan del servidor."
      >
        <SwitchRow
          id="push-grades-switch"
          label="Notificaciones de calificaciones (Push)"
          description="Alerta en segundo plano cuando se publiquen notas en base 20"
          checked={preferences.gradeNotificationsEnabled}
          onToggle={handleToggleGrades}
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
        {webcalUrl ? (
          <div className="space-y-1 px-4 py-3">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Enlace de suscripción
            </p>
            <p className="break-all rounded-lg bg-[var(--surface-elevated)] px-3 py-2 font-mono text-xs text-[var(--text-primary)]">
              {webcalUrl}
            </p>
          </div>
        ) : null}
      </SettingsGroup>

      {syncError ? (
        <p role="alert" className="px-2 text-xs text-red-600">
          {syncError}
        </p>
      ) : null}
    </div>
  );
}
