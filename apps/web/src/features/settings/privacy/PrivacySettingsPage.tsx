import { SignOut, Trash } from "@phosphor-icons/react";
import { PageLayout } from "../../../app/layout/PageLayout.tsx";
import { useState } from "react";
import { logoutAndWipeLocalData, wipeLocalAndRemoteData } from "../../../lib/auth/sessionLogout.ts";
import { wipeAllCalendarEventsData } from "../../../lib/sync/calendarSyncService.ts";
import { toast } from "../../../lib/ui/toast/toastStore.ts";
import { SettingsGroup } from "../component/SettingsShared.tsx";

export function PrivacySettingsPage() {
  const [confirmWipeCalendarOpen, setConfirmWipeCalendarOpen] = useState(false);
  const [isWipingCalendar, setIsWipingCalendar] = useState(false);
  const [confirmWipeOpen, setConfirmWipeOpen] = useState(false);
  const [isWipingAll, setIsWipingAll] = useState(false);

  function handleLogout() {
    void logoutAndWipeLocalData();
  }

  async function handleConfirmWipeCalendar() {
    if (isWipingCalendar) {
      return;
    }
    setIsWipingCalendar(true);
    try {
      await wipeAllCalendarEventsData();
      setConfirmWipeCalendarOpen(false);
      toast.info("Se eliminaron todos los datos de eventos del calendario.");
    } catch {
      toast.error(
        "No se pudieron eliminar los datos de eventos del calendario en el servidor. Verifica tu conexión e inténtalo de nuevo.",
      );
    } finally {
      setIsWipingCalendar(false);
    }
  }

  async function handleConfirmWipeAll() {
    if (isWipingAll) {
      return;
    }
    setIsWipingAll(true);
    try {
      await wipeLocalAndRemoteData();
      setConfirmWipeOpen(false);
    } catch {
      toast.error(
        "No se pudieron eliminar los datos remotos del servidor. Verifica tu conexión e inténtalo de nuevo.",
      );
    } finally {
      setIsWipingAll(false);
    }
  }

  return (
    <PageLayout
      title="Sesión y privacidad"
      isSubmodule
      backTo="/settings"
      contentWidth="narrow"
    >
      <div className="space-y-4">
      <SettingsGroup title="Sesión y privacidad">
        <div className="p-4">
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-2.5 text-sm font-semibold text-[var(--danger)] transition hover:brightness-95 dark:hover:brightness-110"
          >
            <SignOut weight="bold" aria-hidden="true" className="h-4 w-4" />
            <span>Cerrar sesión y borrar token</span>
          </button>
        </div>
      </SettingsGroup>

      <SettingsGroup title="Datos del calendario">
        <div className="p-4">
          <button
            type="button"
            onClick={() => {
              setConfirmWipeCalendarOpen(true);
            }}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-2.5 text-sm font-semibold text-[var(--danger)] transition hover:brightness-95 dark:hover:brightness-110"
          >
            <Trash weight="bold" aria-hidden="true" className="h-4 w-4" />
            <span>Borrar datos de eventos del calendario</span>
          </button>
        </div>
      </SettingsGroup>

      <SettingsGroup title="Cerrar sesión y eliminar datos">
        <div className="p-4">
          <button
            type="button"
            onClick={() => {
              setConfirmWipeOpen(true);
            }}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--danger)] px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-95 dark:hover:brightness-110"
          >
            <Trash weight="bold" aria-hidden="true" className="h-4 w-4" />
            <span>Borrar todos los datos locales y remotos</span>
          </button>
        </div>
      </SettingsGroup>

      {confirmWipeCalendarOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <dialog
            open
            aria-labelledby="wipe-calendar-events-title"
            className="static m-0 w-full max-w-sm space-y-4 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-5 shadow-xl"
          >
            <div className="space-y-1.5">
              <h2
                id="wipe-calendar-events-title"
                className="text-base font-bold text-[var(--text-primary)]"
              >
                ¿Borrar todos los datos de eventos del calendario?
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Esta acción es irreversible. Se eliminarán todos tus eventos personalizados, eventos
                extraídos, el registro de evaluaciones extraídas y los eventos de Canvas ocultados,
                tanto en este navegador como en el servidor remoto. Tu sesión y el resto de tus
                datos no se verán afectados.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isWipingCalendar}
                onClick={() => {
                  setConfirmWipeCalendarOpen(false);
                }}
                className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--surface-hover)] disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isWipingCalendar}
                onClick={() => {
                  void handleConfirmWipeCalendar();
                }}
                className="rounded-xl bg-[var(--danger)] px-3.5 py-2 text-xs font-semibold text-white transition hover:brightness-95 disabled:opacity-60"
              >
                {isWipingCalendar ? "Borrando..." : "Sí, borrar eventos"}
              </button>
            </div>
          </dialog>
        </div>
      ) : null}

      {confirmWipeOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <dialog
            open
            aria-labelledby="wipe-all-data-title"
            className="static m-0 w-full max-w-sm space-y-4 rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-5 shadow-xl"
          >
            <div className="space-y-1.5">
              <h2
                id="wipe-all-data-title"
                className="text-base font-bold text-[var(--text-primary)]"
              >
                ¿Borrar todos tus datos?
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Esta acción es irreversible. Se cerrará tu sesión y se eliminarán todos los archivos
                offline, caché, claves de IA, sesiones de Google/MCP y notificaciones en este
                navegador, además de todos tus datos sincronizados en el servidor remoto.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isWipingAll}
                onClick={() => {
                  setConfirmWipeOpen(false);
                }}
                className="rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--surface-hover)] disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isWipingAll}
                onClick={() => {
                  void handleConfirmWipeAll();
                }}
                className="rounded-xl bg-[var(--danger)] px-3.5 py-2 text-xs font-semibold text-white transition hover:brightness-95 disabled:opacity-60"
              >
                {isWipingAll ? "Borrando..." : "Sí, borrar todo"}
              </button>
            </div>
          </dialog>
        </div>
      ) : null}
    </div>
    </PageLayout>
  );
}
