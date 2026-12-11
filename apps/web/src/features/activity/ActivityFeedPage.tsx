import {
  convertScoreStatisticsToBase20,
  formatBase20,
  getUtcMinus4DateParts,
  toBase20,
  type AppUpdateRecord,
  type AssignmentDiffRecord,
  type AssignmentFieldDiff,
  type CanvasAssignment,
} from "@modulo7/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { appUpdatesQueryOptions } from "../../lib/appUpdates/appUpdatesApi.ts";
import { favoriteAssignmentsQueryOptions } from "../../lib/canvas/queries.ts";
import { updateActivityLastSeenOnWorker } from "../../lib/push/pushApi.ts";
import {
  getStoredServerSyncEnabled,
  setStoredLastSeenActivityAt,
  usePat,
} from "../../lib/storage/preferences.ts";
import { Card } from "../../component/Card.tsx";
import { EmptyState } from "../../component/EmptyState.tsx";
import { LoadingState } from "../../component/LoadingState.tsx";
import { MarkdownContent } from "../../component/MarkdownContent.tsx";

const SPANISH_MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
] as const;

type ActivityFeedEntry =
  | { kind: "app_update"; key: string; timestampMs: number; update: AppUpdateRecord }
  | { kind: "diff"; key: string; timestampMs: number; diff: AssignmentDiffRecord }
  | { kind: "graded"; key: string; timestampMs: number; assignment: CanvasAssignment };

interface ActivityDayGroup {
  key: string;
  label: string;
  items: ActivityFeedEntry[];
}

function parseTimestampMs(raw: string | null | undefined): number {
  if (!raw) {
    return 0;
  }
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function padTwo(value: number): string {
  return String(value).padStart(2, "0");
}

function groupActivityEntriesByDay(
  entries: readonly ActivityFeedEntry[],
  nowMs: number,
): ActivityDayGroup[] {
  const todayParts = getUtcMinus4DateParts(Reflect.construct(Date, [nowMs]) as Date);
  const groups: ActivityDayGroup[] = [];
  const groupsByKey = new Map<string, ActivityDayGroup>();

  for (const entry of entries) {
    let key: string;
    let label: string;

    if (entry.timestampMs > 0) {
      const parts = getUtcMinus4DateParts(Reflect.construct(Date, [entry.timestampMs]) as Date);
      key = `${String(parts.year).padStart(4, "0")}-${padTwo(parts.month)}-${padTwo(parts.day)}`;
      const isToday =
        parts.year === todayParts.year &&
        parts.month === todayParts.month &&
        parts.day === todayParts.day;
      if (isToday) {
        label = "Hoy";
      } else {
        const monthName = SPANISH_MONTHS[parts.month - 1] ?? "";
        label =
          parts.year === todayParts.year
            ? `${parts.day} de ${monthName}`
            : `${parts.day} de ${monthName} de ${parts.year}`;
      }
    } else {
      key = "unknown";
      label = "Sin fecha";
    }

    let group = groupsByKey.get(key);
    if (!group) {
      group = { key, label, items: [] };
      groupsByKey.set(key, group);
      groups.push(group);
    }
    group.items.push(entry);
  }

  return groups;
}

function formatDiffDate(value: string | number | null): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    return "Sin fecha";
  }
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) {
    return value;
  }
  return (Reflect.construct(Date, [parsed]) as Date).toLocaleString("es-VE");
}

function formatDiffChangeLine(change: AssignmentFieldDiff): string {
  if (change.field === "due_at") {
    return `Fecha límite: ${formatDiffDate(change.previousValue)} → ${formatDiffDate(change.currentValue)}`;
  }
  if (change.field === "points_possible") {
    const prev = change.previousValue ?? "Sin puntaje";
    const curr = change.currentValue ?? "Sin puntaje";
    return `Puntaje: ${prev} → ${curr}`;
  }
  return "Instrucciones actualizadas";
}

export function ActivityFeedPage() {
  const token = usePat() ?? "";
  const [nowMs] = useState(() => Date.now());
  const assignmentsQuery = useQuery(favoriteAssignmentsQueryOptions(token));
  const appUpdatesQuery = useQuery(appUpdatesQueryOptions());

  const gradedItems = (assignmentsQuery.data?.assignments ?? []).filter(
    (assignment) =>
      assignment.submission?.workflow_state === "graded" || assignment.submission?.score != null,
  );
  const diffItems = assignmentsQuery.data?.diffs ?? [];
  const appUpdates = appUpdatesQuery.data ?? [];
  const courseNameById = assignmentsQuery.data?.courseNameById ?? {};

  const entries: ActivityFeedEntry[] = [
    ...appUpdates.map((update): ActivityFeedEntry => ({
      kind: "app_update",
      key: `app-update:${update.id}`,
      timestampMs: parseTimestampMs(update.publishedAt),
      update,
    })),
    ...diffItems.map((diff): ActivityFeedEntry => ({
      kind: "diff",
      key: `diff:${diff.id}`,
      timestampMs: parseTimestampMs(diff.updatedAt || diff.detectedAt),
      diff,
    })),
    ...gradedItems.map((assignment): ActivityFeedEntry => ({
      kind: "graded",
      key: `graded:${assignment.id}`,
      timestampMs: parseTimestampMs(assignment.submission?.graded_at ?? assignment.updated_at),
      assignment,
    })),
  ].sort((left, right) => {
    if (right.timestampMs !== left.timestampMs) {
      return right.timestampMs - left.timestampMs;
    }
    return left.key.localeCompare(right.key);
  });

  const dayGroups = groupActivityEntriesByDay(entries, nowMs);

  const maxEntryTimestampMs = entries.reduce(
    (max, entry) => (entry.timestampMs > max ? entry.timestampMs : max),
    0,
  );

  useEffect(() => {
    const seenMs = Math.max(Date.now(), maxEntryTimestampMs + 1000);
    const seenIso = (Reflect.construct(Date, [seenMs]) as Date).toISOString();
    setStoredLastSeenActivityAt(seenIso);
    if (token && getStoredServerSyncEnabled()) {
      void updateActivityLastSeenOnWorker(token, seenIso).catch(() => {});
    }
  }, [token, maxEntryTimestampMs]);

  return (
    <section className="space-y-4">
      {assignmentsQuery.isPending && appUpdatesQuery.isPending ? (
        <LoadingState label="Cargando novedades..." />
      ) : dayGroups.length === 0 ? (
        <EmptyState
          title="Sin calificaciones publicadas"
          description="Las notas publicadas de tus materias favoritas aparecerán aquí en escala base 20."
        />
      ) : (
        <div className="space-y-5">
          {dayGroups.map((group) => (
            <div key={group.key} className="space-y-3">
              <div className="flex items-center gap-3">
                <h2 className="shrink-0 text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                  {group.label}
                </h2>
                <div aria-hidden="true" className="h-px flex-1 bg-[var(--surface-border)]" />
              </div>

              <ul className="space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0">
                {group.items.map((entry) => {
                  if (entry.kind === "app_update") {
                    const { update } = entry;
                    return (
                      <li key={entry.key} className="md:h-full">
                        <Card className="space-y-2.5 border-[var(--brand-primary)]/40 md:h-full">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-semibold text-[var(--text-primary)]">
                              {update.title}
                            </p>
                            <span className="shrink-0 rounded-lg border border-[var(--brand-primary)]/40 bg-[var(--brand-primary)]/10 px-2 py-0.5 text-[11px] font-semibold text-[var(--brand-primary)]">
                              Novedad de la app
                            </span>
                          </div>
                          <MarkdownContent
                            text={update.contentMarkdown}
                            className="space-y-1.5 text-xs leading-relaxed text-[var(--text-secondary)]"
                          />
                        </Card>
                      </li>
                    );
                  }

                  if (entry.kind === "diff") {
                    const { diff } = entry;
                    const courseName = courseNameById[diff.courseId] ?? `Curso ${diff.courseId}`;
                    return (
                      <li key={entry.key} className="md:h-full">
                        <Card className="space-y-2 border-[var(--brand-secondary-border)] md:h-full">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-semibold text-[var(--text-primary)]">
                                {diff.assignmentName}
                              </p>
                              <p className="text-xs text-[var(--text-secondary)]">{courseName}</p>
                            </div>
                            <span className="shrink-0 rounded-lg border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--brand-secondary)]">
                              Cambio en tarea
                            </span>
                          </div>
                          <ul className="space-y-1 text-xs text-[var(--text-secondary)]">
                            {diff.changes.map((change) => (
                              <li key={change.field}>{formatDiffChangeLine(change)}</li>
                            ))}
                          </ul>
                        </Card>
                      </li>
                    );
                  }

                  const { assignment } = entry;
                  const base20 = toBase20(assignment.submission?.score, assignment.points_possible);
                  const stats = convertScoreStatisticsToBase20(
                    assignment.score_statistics,
                    assignment.points_possible,
                  );
                  const courseName =
                    courseNameById[assignment.course_id] ?? `Curso ${assignment.course_id}`;

                  return (
                    <li key={entry.key} className="md:h-full">
                      <Card className="space-y-2.5 md:h-full">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-[var(--text-primary)]">
                              {assignment.name}
                            </p>
                            <p className="text-xs text-[var(--text-secondary)]">{courseName}</p>
                          </div>
                          <span className="shrink-0 rounded-xl border border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)] px-2.5 py-1 text-xs font-bold text-[var(--brand-secondary)]">
                            {formatBase20(base20)}
                          </span>
                        </div>

                        {stats ? (
                          <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--surface-elevated)] p-2.5 text-center text-xs">
                            <div>
                              <p className="text-[var(--text-secondary)]">Mínima</p>
                              <p className="font-semibold text-[var(--text-primary)]">
                                {stats.min.toFixed(2)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[var(--text-secondary)]">Promedio</p>
                              <p className="font-semibold text-[var(--text-primary)]">
                                {stats.mean.toFixed(2)}
                              </p>
                            </div>
                            <div>
                              <p className="text-[var(--text-secondary)]">Máxima</p>
                              <p className="font-semibold text-[var(--text-primary)]">
                                {stats.max.toFixed(2)}
                              </p>
                            </div>
                          </div>
                        ) : null}
                      </Card>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
