import type { CanvasCourse } from "@modulo7/shared";
import { Minus, Plus, WarningCircle, X } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link } from "react-router";
import { Card } from "../../../component/Card.tsx";
import {
  calculateCourseAbsenceStats,
  useScheduleData,
  type CourseAbsenceStatus,
} from "../../schedule/scheduleService.ts";
import {
  courseAbsenceQueryKey,
  syncCourseAbsencesWithWorker,
  useAdjustCourseAbsenceMutation,
  useCourseAbsence,
} from "../absencesRepository.ts";

interface CourseAbsencesModalProps {
  courseId: number;
  courseName: string;
  course?: Pick<CanvasCourse, "id" | "course_code" | "name">;
  onClose: () => void;
}

const BAR_COLOR_BY_STATUS: Record<Exclude<CourseAbsenceStatus, "no_schedule">, string> = {
  normal: "bg-emerald-500",
  warning: "bg-amber-500",
  exceeded: "bg-red-500",
};

function formatPercent(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

export function CourseAbsencesModal({
  courseId,
  courseName,
  course,
  onClose,
}: CourseAbsencesModalProps) {
  const queryClient = useQueryClient();
  const absenceQuery = useCourseAbsence(courseId);
  const adjustMutation = useAdjustCourseAbsenceMutation(courseId);
  const scheduleQuery = useScheduleData();

  useEffect(() => {
    let cancelled = false;
    void syncCourseAbsencesWithWorker().then((merged) => {
      if (cancelled || !merged) {
        return;
      }
      const remoteEntry = merged[String(courseId)];
      if (remoteEntry) {
        queryClient.setQueryData(courseAbsenceQueryKey(courseId), {
          courseId,
          count: remoteEntry.count,
          updatedAt: remoteEntry.updatedAt,
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [courseId, queryClient]);

  const currentCount = absenceQuery.data?.count ?? 0;
  const stats = calculateCourseAbsenceStats(
    course ?? { id: courseId, name: courseName, course_code: "" },
    scheduleQuery.data?.blocks,
    currentCount,
  );

  const barClass = stats.status !== "no_schedule" ? BAR_COLOR_BY_STATUS[stats.status] : null;
  const barWidthPercent = Math.min(100, Math.max(0, (stats.percentOfSemester / 25) * 100));

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="course-absences-modal-title"
      className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none items-center justify-center border-0 bg-black/50 px-4 py-6 backdrop-blur-xs"
    >
      <Card className="w-full max-w-sm space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="course-absences-modal-title"
              className="text-lg font-bold text-[var(--text-primary)]"
            >
              Faltas
            </h2>
            <p className="truncate text-xs text-[var(--text-secondary)]">{courseName}</p>
          </div>
          <button
            type="button"
            aria-label="Cerrar modal de faltas"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] transition hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <X weight="bold" aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col items-center py-1">
          <div className="flex items-center gap-5">
            <button
              type="button"
              aria-label="Restar una falta"
              disabled={currentCount <= 0}
              onClick={() => {
                adjustMutation.mutate(-1);
              }}
              className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-elevated)] text-[var(--text-primary)] transition hover:border-[var(--brand-primary)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Minus weight="bold" aria-hidden="true" className="h-5 w-5" />
            </button>

            <span
              data-testid="course-absences-count"
              className="min-w-16 text-center text-5xl font-extrabold tabular-nums text-[var(--text-primary)]"
            >
              {currentCount}
            </span>

            <button
              type="button"
              aria-label="Sumar una falta"
              onClick={() => {
                adjustMutation.mutate(1);
              }}
              className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--brand-primary)] text-[var(--brand-primary-fg)] transition hover:bg-[var(--brand-primary-hover)]"
            >
              <Plus weight="bold" aria-hidden="true" className="h-5 w-5" />
            </button>
          </div>
        </div>

        {stats.hasSchedule && barClass ? (
          <div className="space-y-1.5 rounded-xl border border-[var(--surface-border)] bg-[var(--surface-elevated)]/60 p-3.5">
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-border)]">
              <div
                className={`h-full rounded-full transition-all ${barClass}`}
                style={{ width: `${barWidthPercent}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>{formatPercent(stats.percentOfSemester)} de las clases</span>
              <span className="font-semibold text-[var(--text-primary)]">
                Máximo: {stats.maxAbsences25} {stats.maxAbsences25 === 1 ? "falta" : "faltas"}
              </span>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
            <WarningCircle weight="bold" aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-1">
              <p className="leading-relaxed">
                Esta materia no tiene bloques en tu horario local. Importa tu horario para calcular
                el total mensual, el semestre de 15 semanas y el tope del 25%.
              </p>
              <Link
                to="/settings/schedule"
                onClick={onClose}
                className="inline-block font-semibold underline"
              >
                Importar horario
              </Link>
            </div>
          </div>
        )}
      </Card>
    </dialog>
  );
}
