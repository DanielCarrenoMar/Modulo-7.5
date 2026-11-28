import type { CoursesViewMode } from "@modulo7/shared";
import {
  setStoredCoursesView,
  useCoursesViewPreference,
} from "../../../lib/storage/preferences.ts";
import { Card } from "../../../ui/Card.tsx";

const COURSES_VIEW_OPTIONS: ReadonlyArray<{ value: CoursesViewMode; label: string }> = [
  { value: "blocks", label: "Bloques" },
  { value: "list", label: "Lista" },
];

export function CoursesViewSection() {
  const currentCoursesView = useCoursesViewPreference();

  return (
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
  );
}
