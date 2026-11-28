import type { CanvasAssignment } from "./types/canvas.ts";
import type { CalendarDeadlineEvent, LocalAiEvaluation } from "./types/domain.ts";

export interface AssignmentsToCalendarEventsOptions {
  now?: number;
  maxOverdueMs?: number;
  courseColorById?: Readonly<Record<number, string>>;
}

export interface AiEvaluationsToCalendarEventsOptions {
  now?: number;
  maxOverdueMs?: number;
  courseColorById?: Readonly<Record<number, string>>;
}

export interface FilterCalendarEventsOptions {
  now?: number;
  maxOverdueMs?: number;
}

export interface GenerateIcsOptions {
  calendarName?: string;
  prodId?: string;
  dtStamp?: string;
  now?: number;
  maxOverdueMs?: number;
}

const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function parseTimestamp(isoDate: string | null | undefined): number | null {
  if (!isoDate) {
    return null;
  }
  const timestamp = Date.parse(isoDate);
  if (Number.isNaN(timestamp)) {
    return null;
  }
  return timestamp;
}

function padTwo(value: number): string {
  return String(value).padStart(2, "0");
}

function formatIcsUtcTimestamp(timestampMs: number): string {
  const date = Reflect.construct(Date, [timestampMs]) as Date;
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = padTwo(date.getUTCMonth() + 1);
  const day = padTwo(date.getUTCDate());
  const hours = padTwo(date.getUTCHours());
  const minutes = padTwo(date.getUTCMinutes());
  const seconds = padTwo(date.getUTCSeconds());
  return `${year}${month}${day}T${hours}${minutes}${seconds}Z`;
}

function formatAllDayDateRange(timestampMs: number): { start: string; end: string } {
  const date = Reflect.construct(Date, [timestampMs]) as Date;
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();
  const nextDay = Reflect.construct(Date, [year, month, day + 1]) as Date;

  const start = `${String(year).padStart(4, "0")}${padTwo(month + 1)}${padTwo(day)}`;
  const end = `${String(nextDay.getFullYear()).padStart(4, "0")}${padTwo(nextDay.getMonth() + 1)}${padTwo(nextDay.getDate())}`;

  return { start, end };
}

function escapeIcsText(raw: string): string {
  return raw
    .replaceAll("\\", "\\\\")
    .replaceAll("\r\n", "\\n")
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\n")
    .replaceAll(",", "\\,")
    .replaceAll(";", "\\;");
}

function stripHtmlTags(rawHtml: string | null | undefined): string | undefined {
  if (!rawHtml) {
    return undefined;
  }
  const text = rawHtml
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > 0 ? text : undefined;
}

export function assignmentsToCalendarEvents(
  assignments: readonly CanvasAssignment[],
  courseNameById: Readonly<Record<number, string>>,
  options?: AssignmentsToCalendarEventsOptions,
): CalendarDeadlineEvent[] {
  const items: Array<{ timestamp: number; event: CalendarDeadlineEvent }> = [];
  const nowMs = options?.now ?? Date.now();
  const maxOverdueMs = options?.maxOverdueMs ?? ONE_WEEK_MS;
  const minTimestamp = nowMs - maxOverdueMs;

  for (const assignment of assignments) {
    if (assignment.published === false) {
      continue;
    }

    const timestamp = parseTimestamp(assignment.due_at);
    if (timestamp === null || !assignment.due_at || timestamp < minTimestamp) {
      continue;
    }

    const courseName = courseNameById[assignment.course_id] ?? `Curso ${assignment.course_id}`;
    const description = stripHtmlTags(assignment.description);

    const event: CalendarDeadlineEvent = {
      uid: `assignment-${assignment.id}@modulo7.ucab.edu.ve`,
      courseId: assignment.course_id,
      courseName,
      title: assignment.name,
      dueAt: assignment.due_at,
      url: assignment.html_url,
      source: "canvas_assignment",
      ...(description ? { description } : {}),
    };

    items.push({ timestamp, event });
  }

  items.sort((left, right) => {
    if (left.timestamp !== right.timestamp) {
      return left.timestamp - right.timestamp;
    }
    return left.event.uid.localeCompare(right.event.uid);
  });

  return items.map((item) => item.event);
}

export function generateIcsCalendar(
  events: readonly CalendarDeadlineEvent[],
  options?: GenerateIcsOptions,
): string {
  const calendarName = options?.calendarName ?? "Módulo 7 — Entregas";
  const prodId = options?.prodId ?? "-//Módulo 7//Calendario de Entregas//ES";
  const dtStampMs = parseTimestamp(options?.dtStamp) ?? Date.now();
  const dtStamp = formatIcsUtcTimestamp(dtStampMs);

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${prodId}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  for (const event of events) {
    const startMs = parseTimestamp(event.dueAt);
    if (startMs === null) {
      continue;
    }

    const { start, end } = formatAllDayDateRange(startMs);
    const summary = `${event.title} (${event.courseName})`;

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${event.uid}`);
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`DTSTART;VALUE=DATE:${start}`);
    lines.push(`DTEND;VALUE=DATE:${end}`);
    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    if (event.description) {
      lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`);
    }
    if (event.url) {
      lines.push(`URL:${event.url}`);
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

export function buildGoogleCalendarUrl(event: CalendarDeadlineEvent): string {
  const calendarUrl = URL.parse("https://calendar.google.com/calendar/render");
  if (!calendarUrl) {
    throw Error("Unable to construct Google Calendar URL");
  }

  calendarUrl.searchParams.set("action", "TEMPLATE");
  calendarUrl.searchParams.set("text", `${event.title} — ${event.courseName}`);

  const startMs = parseTimestamp(event.dueAt);
  if (startMs !== null) {
    const { start, end } = formatAllDayDateRange(startMs);
    calendarUrl.searchParams.set("dates", `${start}/${end}`);
  }

  if (event.description) {
    calendarUrl.searchParams.set("details", event.description);
  }

  return calendarUrl.toString();
}

export function buildIcsDataUrl(
  events: readonly CalendarDeadlineEvent[],
  options?: GenerateIcsOptions,
): string {
  const icsContent = generateIcsCalendar(events, options);
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(icsContent)}`;
}

export function mapCourseColorToIcsColor(_hexColor: string | null | undefined): string | null {
  throw Error("Not implemented");
}

export function filterCalendarEventsByAge(
  _events: readonly CalendarDeadlineEvent[],
  _options?: FilterCalendarEventsOptions,
): CalendarDeadlineEvent[] {
  throw Error("Not implemented");
}

export function aiEvaluationsToCalendarEvents(
  _evaluations: readonly LocalAiEvaluation[],
  _options?: AiEvaluationsToCalendarEventsOptions,
): CalendarDeadlineEvent[] {
  throw Error("Not implemented");
}
