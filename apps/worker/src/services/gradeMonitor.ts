import {
  convertScoreStatisticsToBase20,
  formatBase20,
  toBase20,
  type Base20ScoreStatistics,
  type CalendarDeadlineEvent,
  type CanvasAssignment,
} from "@modulo7/shared";
import type { StoredGradeState } from "../db/repositories.ts";

export interface GradeNotificationUpdate {
  assignmentId: number;
  courseId: number;
  courseName: string;
  assignmentName: string;
  scoreBase20: number | null;
  scoreLabel: string;
  scoreStatisticsBase20: Base20ScoreStatistics | null;
  gradedAt: string | null;
  stateHash: string;
  title: string;
  body: string;
}

export interface DetectGradeUpdatesResult {
  updates: GradeNotificationUpdate[];
  nextStates: StoredGradeState[];
}

export interface DueReminderNotification {
  eventUid: string;
  courseId: number;
  courseName: string;
  title: string;
  dueAt: string;
  windowHours: number;
  reminderKey: string;
  body: string;
}

export interface DetectDueRemindersOptions {
  now: number;
  remindersEnabled: boolean;
  reminderWindowsHours: readonly number[];
}

const MS_PER_HOUR = 60 * 60 * 1000;

function isGradedSubmission(assignment: CanvasAssignment): boolean {
  const sub = assignment.submission;
  if (!sub) {
    return false;
  }
  return (
    sub.workflow_state === "graded" ||
    sub.graded_at != null ||
    (sub.score != null && Number.isFinite(sub.score))
  );
}

export function detectGradeUpdates(
  userId: string,
  assignments: readonly CanvasAssignment[],
  previousStates: readonly StoredGradeState[],
  courseNameById: Readonly<Record<number, string>>,
  nowIso: string = Reflect.construct(Date, []).toISOString(),
): DetectGradeUpdatesResult {
  const previousByAssignmentId = new Map<number, StoredGradeState>();
  for (const state of previousStates) {
    previousByAssignmentId.set(state.assignmentId, state);
  }

  const nextByAssignmentId = new Map<number, StoredGradeState>(previousByAssignmentId);
  const updates: GradeNotificationUpdate[] = [];

  for (const assignment of assignments) {
    if (!isGradedSubmission(assignment) || !assignment.submission) {
      continue;
    }

    const submission = assignment.submission;
    const scoreBase20 = toBase20(submission.score, assignment.points_possible);
    const scoreStatisticsBase20 = convertScoreStatisticsToBase20(
      assignment.score_statistics,
      assignment.points_possible,
    );
    const scoreLabel =
      scoreBase20 !== null
        ? formatBase20(scoreBase20)
        : submission.grade
          ? String(submission.grade)
          : "Calificado";

    const stateHash = [
      assignment.id,
      submission.score ?? "null",
      submission.grade ?? "null",
      submission.graded_at ?? "null",
      assignment.points_possible ?? "null",
    ].join(":");

    const nextState: StoredGradeState = {
      userId,
      assignmentId: assignment.id,
      courseId: assignment.course_id,
      score: submission.score ?? null,
      gradedAt: submission.graded_at ?? null,
      stateHash,
      updatedAt: nowIso,
    };
    nextByAssignmentId.set(assignment.id, nextState);

    const prev = previousByAssignmentId.get(assignment.id);
    if (prev && prev.stateHash === stateHash) {
      continue;
    }

    const courseName = courseNameById[assignment.course_id] ?? `Curso ${assignment.course_id}`;
    const statsText = scoreStatisticsBase20
      ? ` — Prom. sección: ${scoreStatisticsBase20.mean.toFixed(2)} / 20`
      : "";
    const title = `Calificación: ${courseName}`;
    const body = `${assignment.name}: ${scoreLabel}${statsText}`;

    updates.push({
      assignmentId: assignment.id,
      courseId: assignment.course_id,
      courseName,
      assignmentName: assignment.name,
      scoreBase20,
      scoreLabel,
      scoreStatisticsBase20,
      gradedAt: submission.graded_at ?? null,
      stateHash,
      title,
      body,
    });
  }

  return {
    updates,
    nextStates: Array.from(nextByAssignmentId.values()),
  };
}

function formatReminderWindow(hours: number): string {
  if (hours >= 24 && hours % 24 === 0) {
    const days = hours / 24;
    return days === 1 ? "1 día" : `${days} días`;
  }
  return `${hours}h`;
}

export function detectDueReminders(
  events: readonly CalendarDeadlineEvent[],
  sentReminderKeys: readonly string[],
  options: DetectDueRemindersOptions,
): DueReminderNotification[] {
  if (!options.remindersEnabled) {
    return [];
  }

  const validWindows = [...options.reminderWindowsHours]
    .filter((hours) => Number.isFinite(hours) && hours > 0)
    .sort((left, right) => left - right);

  if (validWindows.length === 0) {
    return [];
  }

  const sentSet = new Set(sentReminderKeys);
  const notifications: DueReminderNotification[] = [];

  for (const event of events) {
    const dueMs = Date.parse(event.dueAt);
    if (Number.isNaN(dueMs)) {
      continue;
    }

    const remainingMs = dueMs - options.now;
    if (remainingMs <= 0) {
      continue;
    }

    const matchedWindow = validWindows.find((hours) => remainingMs <= hours * MS_PER_HOUR);
    if (matchedWindow === undefined) {
      continue;
    }

    const reminderKey = `${event.uid}:${event.dueAt}:${matchedWindow}h`;
    if (sentSet.has(reminderKey)) {
      continue;
    }
    sentSet.add(reminderKey);

    const windowLabel = formatReminderWindow(matchedWindow);
    notifications.push({
      eventUid: event.uid,
      courseId: event.courseId,
      courseName: event.courseName,
      title: `Recordatorio (${windowLabel}): ${event.courseName}`,
      dueAt: event.dueAt,
      windowHours: matchedWindow,
      reminderKey,
      body: `${event.title} (${event.courseName}) vence en menos de ${windowLabel}`,
    });
  }

  return notifications;
}
