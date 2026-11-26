import type { ThemePreference } from "@modulo7/shared";
import { useQueryClient } from "@tanstack/react-query";
import { setStoredPat, useThemePreference } from "../../lib/storage/preferences.ts";
import { applyThemePreference } from "../../lib/theme/ThemeProvider.tsx";
import { Card } from "../../ui/Card.tsx";

const THEME_OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string }> = [
  { value: "light", label: "Claro" },
  { value: "dark", label: "Oscuro" },
  { value: "system", label: "Sistema" },
];

export function SettingsPage() {
  const queryClient = useQueryClient();
  const currentTheme = useThemePreference();

  function handleLogout() {
    setStoredPat(null);
    queryClient.clear();
  }

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">Ajustes</h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Preferencias y sesión local de Módulo 7
        </p>
      </div>

      <Card className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Modo visual</h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Elige cómo se ve Módulo 7 en tu dispositivo.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {THEME_OPTIONS.map((option) => {
            const isSelected = currentTheme === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  applyThemePreference(option.value);
                }}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  isSelected
                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                    : "border-[var(--surface-border)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:border-[var(--brand-secondary)]"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </Card>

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
    </section>
  );
}
