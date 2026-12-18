import type { CanvasCourse } from "@modulo7/shared";
import { CaretRight } from "@phosphor-icons/react";
import type { CSSProperties } from "react";
import { FileItemRow } from "../../../component/FileItemRow.tsx";
import { usePat } from "../../../lib/auth/canvasSession.ts";
import { useUserColors } from "../../../lib/canvas/canvasService.ts";
import { resolveCourseColor } from "../../../lib/domain/courseVisuals.ts";
import { MAX_RECENT_FILES, useRecentFiles } from "../../../lib/domain/recentFilesStore.ts";
import { useCourseColorsPreference } from "../../../lib/ui/preferences/preferencesStore.ts";

interface RecentFilesSectionProps {
  courses: readonly CanvasCourse[];
  customColors?: Record<string, string>;
  localCourseColors?: Readonly<Record<string, string>>;
}

export function RecentFilesSection({
  courses,
  customColors,
  localCourseColors,
}: RecentFilesSectionProps) {
  const token = usePat() ?? "";
  const colorsQuery = useUserColors(token);
  const storedLocalCourseColors = useCourseColorsPreference();
  const resolvedCustomColors = customColors ?? colorsQuery.data?.custom_colors;
  const resolvedLocalCourseColors = localCourseColors ?? storedLocalCourseColors;
  const recentFiles = useRecentFiles().slice(0, MAX_RECENT_FILES);

  const courseNameById = new Map<number, string>();
  for (const course of courses) {
    const trimmed = course.name.trim();
    if (trimmed) {
      courseNameById.set(course.id, trimmed);
    }
  }

  return (
    <section
      aria-labelledby="recent-files-heading"
      data-testid="recent-files-section"
      className="space-y-3 rounded-3xl border border-[var(--surface-border)]/75 bg-[var(--surface-card)]/85 p-4 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.14)] backdrop-blur-xl"
    >
      <h2
        id="recent-files-heading"
        className="text-base font-bold leading-snug tracking-tight text-[var(--text-primary)]"
      >
        Archivos recientes
      </h2>

      {recentFiles.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--surface-border)] bg-[var(--surface-bg)]/60 px-3.5 py-3 text-xs text-[var(--text-secondary)]">
          Aún no has abierto ningún archivo. Los últimos 4 aparecerán aquí.
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {recentFiles.map((entry) => {
            const courseLabel = entry.courseName ?? courseNameById.get(entry.courseId);
            const courseColor = resolveCourseColor(
              entry.courseId,
              resolvedCustomColors,
              resolvedLocalCourseColors,
            );
            return (
              <FileItemRow
                key={`${entry.courseId}:${entry.fileId}`}
                title={entry.displayName}
                linkAriaLabel={entry.displayName}
                subtitle={courseLabel ? `En ${courseLabel}` : undefined}
                href={`/courses/${entry.courseId}/files/${entry.fileId}`}
                style={{ "--course-color": courseColor } as CSSProperties}
                dataCourseColor={courseColor}
                className="recent-file-row group flex items-center justify-between gap-2 rounded-xl border border-[var(--surface-border)]/75 bg-[var(--surface-bg)]/65 px-3 py-2.5 text-sm text-[var(--text-primary)] transition hover:border-[var(--brand-secondary)] hover:bg-[var(--surface-card)]"
                trailing={
                  <CaretRight
                    size={15}
                    weight="bold"
                    aria-hidden="true"
                    className="shrink-0 text-[var(--text-secondary)] transition group-hover:translate-x-0.5 group-hover:text-[var(--brand-secondary)]"
                  />
                }
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}
