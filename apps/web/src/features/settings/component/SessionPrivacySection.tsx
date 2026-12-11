import { useQueryClient } from "@tanstack/react-query";
import { setStoredPat } from "../../../lib/storage/preferences.ts";
import { Card } from "../../../component/Card.tsx";

export function SessionPrivacySection() {
  const queryClient = useQueryClient();

  function handleLogout() {
    setStoredPat(null);
    queryClient.clear();
  }

  return (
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
  );
}
