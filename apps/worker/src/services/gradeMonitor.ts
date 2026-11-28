import type {
  Base20ScoreStatistics,
  CalendarDeadlineEvent,
  CanvasAssignment,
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

export function detectGradeUpdates(
  _userId: string,
  _assignments: readonly CanvasAssignment[],
  _previousStates: readonly StoredGradeState[],
  _courseNameById: Readonly<Record<number, string>>,
  _nowIso?: string,
): DetectGradeUpdatesResult {
  throw Error("Not implemented");
}

export function detectDueReminders(
  _events: readonly CalendarDeadlineEvent[],
  _sentReminderKeys: readonly string[],
  _options: DetectDueRemindersOptions,
): DueReminderNotification[] {
  throw Error("Not implemented");
}
