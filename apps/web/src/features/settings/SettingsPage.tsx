import type { CoursesViewMode, ThemePreference } from "@modulo7/shared";
import { useQueryClient } from "@tanstack/react-query";
import {
  setStoredCoursesView,
  setStoredPat,
  useCoursesViewPreference,
  useThemePreference,
} from "../../lib/storage/preferences.ts";
import { applyThemePreference } from "../../lib/theme/ThemeProvider.tsx";
import { Card } from "../../ui/Card.tsx";

const THEME_OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string }> = [
  { value: "light", label: "Claro" },
  { value: "dark", label: "Oscuro" },
  { value: "system", label: "Sistema" },
];

const COURSES_VIEW_OPTIONS: ReadonlyArray<{ value: CoursesViewMode; label: string }> = [
  { value: "blocks", label: "Bloques" },
  { value: "list", label: "Lista" },
];

export function SettingsPage() {
  const queryClient = useQueryClient();
  const currentTheme = useThemePreference();
  const currentCoursesView = useCoursesViewPreference();

  function handleLogout() {
    setStoredPat(null);
    queryClient.clear();
  }

  return (
    <section className="space-y-4">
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
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Vista de materias</h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Elige si prefieres ver tus cursos en bloques con portada o en lista compacta.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {COURSES_VIEW_OPTIONS.map((option) => {
            const isSelected = currentCoursesView === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  setStoredCoursesView(option.value);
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
