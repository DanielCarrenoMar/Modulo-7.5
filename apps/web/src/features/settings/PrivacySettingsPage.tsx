import { SignOut } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { setStoredPat } from "../../lib/storage/preferences.ts";
import { SettingsGroup } from "./component/SettingsShared.tsx";

export function PrivacySettingsPage() {
  const queryClient = useQueryClient();

  function handleLogout() {
    setStoredPat(null);
    queryClient.clear();
  }

  return (
    <SettingsGroup
      title="Sesión y privacidad"
      footer="Tu token de acceso personal se guarda únicamente en este dispositivo. Al cerrar sesión se elimina de forma local."
    >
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
  );
}
