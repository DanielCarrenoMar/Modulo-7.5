import { useState } from "react";
import type { NotificationPermissionState } from "../../../../lib/platform/pushApi.ts";
import type { CalendarPlatform } from "../../../../lib/domain/calendarIntegrationStrategy.ts";

interface NotificationPermissionGuideProps {
  permissionState: NotificationPermissionState;
  platform: CalendarPlatform;
  isStandalone: boolean;
  hasActiveDeviceSubscription: boolean | null;
  pushFeaturesEnabled: boolean;
  onRequestPermission: () => Promise<void>;
  onTestNotification: () => Promise<void>;
}

const IOS_INSTALL_STEPS = [
  "Toca el botón Compartir (cuadro con flecha hacia arriba) en Safari.",
  "Selecciona «Agregar a pantalla de inicio».",
  "Abre Módulo 7.5 desde ese ícono y vuelve a Ajustes → Notificaciones.",
] as const;

const UNBLOCK_STEPS_BY_PLATFORM: Record<CalendarPlatform, readonly string[]> = {
  android: [
    "Toca el ícono de ajustes o candado junto a la barra de direcciones (o abre Ajustes de Android → Aplicaciones → Módulo 7.5 / Chrome → Notificaciones).",
    "Cambia el permiso de Notificaciones a «Permitir».",
    "Vuelve a la app y pulsa «Probar notificación».",
  ],
  ios: [
    "Abre Ajustes de tu iPhone o iPad.",
    "Busca «Módulo 7.5» (o entra en Notificaciones → Módulo 7.5).",
    "Activa «Permitir notificaciones» y vuelve a la app.",
  ],
  desktop: [
    "Haz clic en el ícono de candado o configuración del sitio junto a la URL.",
    "Cambia «Notificaciones» a «Permitir».",
    "Recarga la página y pulsa «Probar notificación».",
  ],
};

const SYSTEM_CHECK_STEPS_BY_PLATFORM: Record<CalendarPlatform, readonly string[]> = {
  android: [
    "Mantén presionado el ícono de Módulo 7.5 → Información de la app → Notificaciones y confirma que estén activadas.",
    "Verifica también en Ajustes de Android → Aplicaciones → Chrome → Notificaciones.",
    "Comprueba que no esté activo el modo «No molestar» o el ahorro de batería restrictivo.",
  ],
  ios: [
    "Asegúrate de abrir Módulo 7.5 desde el ícono instalado en tu pantalla de inicio (no desde Safari).",
    "Ve a Ajustes de iOS → Notificaciones → Módulo 7.5 y verifica que «Permitir notificaciones» esté activo.",
    "Revisa que no tengas activo un modo de Concentración o «No molestar».",
  ],
  desktop: [
    "Revisa en los ajustes de notificaciones de tu sistema operativo (Windows / macOS) que el navegador tenga permiso para mostrar avisos.",
    "Comprueba que no esté activo el modo «No molestar» o asistente de concentración.",
  ],
};

function getPermissionSummary(
  permissionState: NotificationPermissionState,
  isIosBrowserTab: boolean,
): { label: string; dotClass: string } {
  if (isIosBrowserTab) {
    return {
      label: "Requiere instalar la app en la pantalla de inicio para recibir notificaciones.",
      dotClass: "bg-amber-500",
    };
  }
  switch (permissionState) {
    case "granted":
      return {
        label: "Notificaciones permitidas en este navegador.",
        dotClass: "bg-emerald-500",
      };
    case "denied":
      return {
        label: "Bloqueadas. Debes habilitarlas manualmente en los ajustes.",
        dotClass: "bg-[var(--danger)]",
      };
    case "unsupported":
      return {
        label: "No compatible con notificaciones en este navegador.",
        dotClass: "bg-[var(--text-secondary)]/50",
      };
    case "default":
      return {
        label: "Pendiente de autorización.",
        dotClass: "bg-amber-500",
      };
  }
}

function StepList({
  title,
  steps,
  note,
}: {
  title: string;
  steps: readonly string[];
  note?: string;
}) {
  return (
    <div className="space-y-2 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)]/70 p-3 text-xs">
      <p className="font-semibold text-[var(--text-primary)]">{title}</p>
      <ol className="list-decimal space-y-1 pl-4 text-[var(--text-secondary)]">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {note ? <p className="text-[11px] text-[var(--text-secondary)]/90">{note}</p> : null}
    </div>
  );
}

/**
 * Displays the current notification permission status along with a platform-aware
 * step-by-step guide to enable or troubleshoot notifications on the device.
 */
export function NotificationPermissionGuide({
  permissionState,
  platform,
  isStandalone,
  hasActiveDeviceSubscription,
  pushFeaturesEnabled,
  onRequestPermission,
  onTestNotification,
}: NotificationPermissionGuideProps) {
  const [showSystemTroubleshoot, setShowSystemTroubleshoot] = useState(false);

  const isIosBrowserTab = platform === "ios" && !isStandalone && permissionState === "unsupported";
  const summary = getPermissionSummary(permissionState, isIosBrowserTab);

  return (
    <div className="space-y-3 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-[min(100%,12rem)] flex-1">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`inline-block h-2 w-2 shrink-0 rounded-full ${summary.dotClass}`}
            />
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              Permiso del dispositivo
            </p>
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{summary.label}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {permissionState !== "unsupported" ? (
            <button
              type="button"
              onClick={() => {
                void onTestNotification();
              }}
              className="inline-flex cursor-pointer items-center justify-center rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)]"
            >
              Probar notificación
            </button>
          ) : null}

          {permissionState === "default" ? (
            <button
              type="button"
              onClick={() => {
                void onRequestPermission();
              }}
              className="inline-flex cursor-pointer items-center justify-center rounded-xl bg-[var(--brand-primary)] px-3 py-2 text-xs font-semibold text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
            >
              Activar permisos
            </button>
          ) : null}
        </div>
      </div>

      {isIosBrowserTab ? (
        <StepList
          title="Cómo activar notificaciones en iPhone / iPad"
          steps={IOS_INSTALL_STEPS}
          note="En iOS 16.4 o superior, las notificaciones web solo funcionan cuando abres la app instalada en tu pantalla de inicio."
        />
      ) : permissionState === "unsupported" ? (
        <p className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)]/70 p-3 text-xs text-[var(--text-secondary)]">
          Este navegador no expone la API de notificaciones push. Prueba abrir Módulo 7.5 en Chrome
          o Edge (Android/escritorio), o instálala desde Safari en iOS 16.4+.
        </p>
      ) : permissionState === "denied" ? (
        <StepList
          title="Cómo desbloquear las notificaciones"
          steps={UNBLOCK_STEPS_BY_PLATFORM[platform]}
        />
      ) : permissionState === "default" ? (
        <p className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)]/70 p-3 text-xs text-[var(--text-secondary)]">
          Pulsa «Activar permisos» y acepta el aviso del navegador para autorizar las alertas en
          este dispositivo.
        </p>
      ) : (
        <div className="space-y-2">
          {pushFeaturesEnabled && hasActiveDeviceSubscription === false ? (
            <p className="text-xs text-[var(--text-secondary)]">
              El navegador tiene permiso, pero este dispositivo aún no registra suscripción push.
              Activa o vuelve a activar un interruptor arriba para sincronizarlo.
            </p>
          ) : null}

          <button
            type="button"
            aria-expanded={showSystemTroubleshoot}
            onClick={() => {
              setShowSystemTroubleshoot((prev) => !prev);
            }}
            className="text-xs font-semibold text-[var(--brand-secondary)] underline underline-offset-2 hover:opacity-80"
          >
            {showSystemTroubleshoot
              ? "Ocultar guía del dispositivo"
              : "¿Probaste y no te llegan las notificaciones?"}
          </button>

          {showSystemTroubleshoot ? (
            <StepList
              title="Revisa los ajustes del sistema"
              steps={SYSTEM_CHECK_STEPS_BY_PLATFORM[platform]}
              note="El navegador no puede detectar si silenciaste la app desde los ajustes del teléfono."
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
