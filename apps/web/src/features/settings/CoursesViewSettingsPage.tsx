import type { CoursesViewMode } from "@modulo7/shared";
import { setStoredCoursesView, useCoursesViewPreference } from "../../lib/storage/preferences.ts";
import { SettingsGroup } from "./component/SettingsShared.tsx";

const COURSES_VIEW_OPTIONS: ReadonlyArray<{
  value: CoursesViewMode;
  label: string;
  description: string;
}> = [
  {
    value: "blocks",
    label: "Bloques",
    description: "Tarjetas con portada de cada materia.",
  },
  {
    value: "list",
    label: "Lista",
    description: "Filas compactas con barra de color.",
  },
];

export function CoursesViewSettingsPage() {
  const currentCoursesView = useCoursesViewPreference();

  return (
    <SettingsGroup
      title="Diseño de materias"
      footer="Elige si prefieres ver tus cursos en bloques con portada o en lista compacta."
    >
      <div className="grid grid-cols-2 gap-2.5 p-4">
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
              className={`rounded-xl border px-3 py-3 text-left transition ${
                isSelected
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                  : "border-[var(--surface-border)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:border-[var(--brand-secondary)]"
              }`}
            >
              <span className="block text-sm font-semibold">{option.label}</span>
              <span
                className={`mt-1 block text-[11px] ${
                  isSelected ? "text-[var(--brand-primary-fg)]/85" : "text-[var(--text-secondary)]"
                }`}
              >
                {option.description}
              </span>
            </button>
          );
        })}
      </div>
    </SettingsGroup>
  );
}
