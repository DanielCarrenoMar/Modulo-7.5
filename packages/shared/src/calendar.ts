import type { CanvasAssignment } from "./types/canvas.ts";
import type { CalendarDeadlineEvent } from "./types/domain.ts";

export interface GenerateIcsOptions {
  calendarName?: string;
  prodId?: string;
  dtStamp?: string;
}

export function assignmentsToCalendarEvents(
  _assignments: readonly CanvasAssignment[],
  _courseNameById: Readonly<Record<number, string>>,
): CalendarDeadlineEvent[] {
  throw Error("Not implemented");
}

export function generateIcsCalendar(
  _events: readonly CalendarDeadlineEvent[],
  _options?: GenerateIcsOptions,
): string {
  throw Error("Not implemented");
}

export function buildGoogleCalendarUrl(_event: CalendarDeadlineEvent): string {
  throw Error("Not implemented");
}
