import type { CanvasAssignment } from "./types/canvas.ts";
import type {
  CalendarDeadlineEvent,
  CalendarEventAttachmentSummary,
  CustomCalendarEvent,
  SerializeSharedCalendarMessageInput,
  SharedCalendarEventPayload,
  SharedCalendarMessagePayload,
} from "./types/domain.ts";

export interface AssignmentsToCalendarEventsOptions {
  now?: number;
  maxOverdueMs?: number;
  courseColorById?: Readonly<Record<number, string>>;
}

export interface CustomEventsToCalendarEventsOptions {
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

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ONE_WEEK_MS = 7 * ONE_DAY_MS;
const UTC_MINUS_4_OFFSET_MS = 4 * 60 * 60 * 1000;
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SPANISH_SHORT_WEEKDAYS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"] as const;
const SPANISH_SHORT_MONTHS = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
] as const;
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

/**
 * Returns the calendar year, 1-based month, and day of month in UTC-4 for a given Date.
 */
export function getUtcMinus4DateParts(date: Date): { year: number; month: number; day: number } {
  const shifted = Reflect.construct(Date, [date.getTime() - UTC_MINUS_4_OFFSET_MS]) as Date;
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

/**
 * Normalizes date-only strings (`YYYY-MM-DD`) to midnight UTC-4 (`T00:00:00-04:00`)
 * so they are not interpreted as UTC midnight (which shifts to 8:00 PM the previous day in UTC-4).
 */
export function normalizeDateOnlyToUtcMinus4(rawDate: string): string {
  const trimmed = rawDate.trim();
  if (DATE_ONLY_PATTERN.test(trimmed)) {
    return `${trimmed}T00:00:00-04:00`;
  }
  return trimmed;
}

function parseTimestamp(isoDate: string | null | undefined): number | null {
  if (!isoDate) {
    return null;
  }
  const normalized = normalizeDateOnlyToUtcMinus4(isoDate);
  const timestamp = Date.parse(normalized);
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

function stripControlChars(raw: string): string {
  let cleaned = "";
  for (const char of raw) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x20 && code !== 0x7f) {
      cleaned += char;
    }
  }
  return cleaned;
}

function escapeIcsText(raw: string): string {
  const normalized = raw
    .replaceAll("\\", "\\\\")
    .replaceAll("\r\n", "\\n")
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\n");
  return stripControlChars(normalized).replaceAll(",", "\\,").replaceAll(";", "\\;");
}

/**
 * Folds an ICS content line to at most 75 UTF-8 octets per RFC 5545 §3.1
 * without splitting multi-byte UTF-8 characters across continuation lines.
 */
function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) {
    return line;
  }

  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;
  let maxBytes = 75;

  for (const char of line) {
    const charBytes = encoder.encode(char).length;
    if (currentBytes + charBytes > maxBytes && current.length > 0) {
      chunks.push(current);
      current = ` ${char}`;
      currentBytes = 1 + charBytes;
      maxBytes = 75;
    } else {
      current += char;
      currentBytes += charBytes;
    }
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks.join("\r\n");
}

const FILE_EXTENSION_PATTERN =
  /\.(pdf|docx?|xlsx?|pptx?|zip|rar|7z|csv|txt|png|jpe?g|webp|mp4|mp3)(?:$|[?#])/i;
const PDF_EXTENSION_PATTERN = /\.pdf(?:$|[?#])/i;

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_match, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : " ";
    });
}

function extractHtmlAttribute(attrs: string, name: string): string {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const match = attrs.match(pattern);
  const rawValue = match?.[1] ?? match?.[2] ?? match?.[3] ?? "";
  return decodeHtmlEntities(rawValue).trim();
}

export function extractHtmlAttachments(
  rawHtml: string | null | undefined,
): CalendarEventAttachmentSummary | undefined {
  if (!rawHtml) {
    return undefined;
  }

  const anchorPattern = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  const seenKeys = new Set<string>();
  let total = 0;
  let pdfCount = 0;

  let match: RegExpExecArray | null = anchorPattern.exec(rawHtml);
  while (match !== null) {
    const attrs = match[1] ?? "";
    const innerText = decodeHtmlEntities((match[2] ?? "").replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .trim();
    const className = extractHtmlAttribute(attrs, "class");
    const href = extractHtmlAttribute(attrs, "href");
    const title = extractHtmlAttribute(attrs, "title");
    const apiEndpoint = extractHtmlAttribute(attrs, "data-api-endpoint");
    const apiReturnType = extractHtmlAttribute(attrs, "data-api-returntype");

    const fileIdMatch = (apiEndpoint || href).match(/\/files\/(\d+)/i);
    const isCanvasFileLink =
      /\binstructure_file_link\b/i.test(className) ||
      /^file$/i.test(apiReturnType) ||
      fileIdMatch !== null;
    const hasFileExtension =
      FILE_EXTENSION_PATTERN.test(href) ||
      FILE_EXTENSION_PATTERN.test(title) ||
      FILE_EXTENSION_PATTERN.test(innerText);

    if (isCanvasFileLink || hasFileExtension) {
      const dedupeKey = fileIdMatch?.[1]
        ? `file:${fileIdMatch[1]}`
        : (href || title || innerText).toLowerCase();
      if (dedupeKey && !seenKeys.has(dedupeKey)) {
        seenKeys.add(dedupeKey);
        total += 1;
        if (
          PDF_EXTENSION_PATTERN.test(title) ||
          PDF_EXTENSION_PATTERN.test(innerText) ||
          PDF_EXTENSION_PATTERN.test(href)
        ) {
          pdfCount += 1;
        }
      }
    }

    match = anchorPattern.exec(rawHtml);
  }

  return total > 0 ? { total, pdfCount } : undefined;
}

export function formatCalendarAttachmentsLabel(
  attachments: CalendarEventAttachmentSummary | null | undefined,
): string | null {
  if (!attachments || attachments.total <= 0) {
    return null;
  }
  if (attachments.pdfCount === attachments.total) {
    return attachments.total === 1 ? "1 PDF adjunto" : `${attachments.total} PDFs adjuntos`;
  }
  return attachments.total === 1 ? "1 archivo adjunto" : `${attachments.total} archivos adjuntos`;
}

function stripHtmlTags(rawHtml: string | null | undefined): string | undefined {
  if (!rawHtml) {
    return undefined;
  }
  const text = decodeHtmlEntities(rawHtml.replace(/<[^>]+>/g, " "))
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
    const attachments = extractHtmlAttachments(assignment.description);
    const color = options?.courseColorById?.[assignment.course_id];

    const event: CalendarDeadlineEvent = {
      uid: `assignment-${assignment.id}@modulo7.ucab.edu.ve`,
      courseId: assignment.course_id,
      courseName,
      title: assignment.name,
      dueAt: assignment.due_at,
      url: assignment.html_url,
      source: "canvas_assignment",
      ...(description ? { description } : {}),
      ...(attachments ? { attachments } : {}),
      ...(color ? { color } : {}),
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

/** Formats a calendar event summary/title as `title [weight%] courseName` separated by spaces. */
function formatCalendarEventTitle(
  event: Pick<CalendarDeadlineEvent, "title" | "weightPercent" | "courseName">,
): string {
  const parts = [event.title.trim()];
  if (typeof event.weightPercent === "number" && Number.isFinite(event.weightPercent)) {
    parts.push(`${event.weightPercent}%`);
  }
  const courseName = event.courseName.trim();
  if (courseName.length > 0) {
    parts.push(courseName);
  }
  return parts.filter((part) => part.length > 0).join(" ");
}

export function generateIcsCalendar(
  events: readonly CalendarDeadlineEvent[],
  options?: GenerateIcsOptions,
): string {
  const calendarName = options?.calendarName ?? "Modulo 7.5";
  const prodId = options?.prodId ?? "-//Modulo 7//Calendario de Entregas//ES";
  const dtStampMs = parseTimestamp(options?.dtStamp) ?? Date.now();
  const dtStamp = formatIcsUtcTimestamp(dtStampMs);

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${stripControlChars(prodId)}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `NAME:${escapeIcsText(calendarName)}`,
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  const visibleEvents = filterCalendarEventsByAge(events, {
    now: options?.now,
    maxOverdueMs: options?.maxOverdueMs,
  });

  for (const event of visibleEvents) {
    const startMs = parseTimestamp(event.dueAt);
    if (startMs === null) {
      continue;
    }

    const { start, end } = formatAllDayDateRange(startMs);
    const summary = formatCalendarEventTitle(event);
    const icsColor = mapCourseColorToIcsColor(event.color);

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${stripControlChars(event.uid)}`);
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`DTSTART;VALUE=DATE:${start}`);
    lines.push(`DTEND;VALUE=DATE:${end}`);
    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    if (event.description) {
      lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`);
    }
    if (event.url) {
      lines.push(`URL:${stripControlChars(event.url)}`);
    }
    if (icsColor) {
      lines.push(`COLOR:${icsColor}`);
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}

export function buildGoogleCalendarUrl(event: CalendarDeadlineEvent): string {
  const calendarUrl = URL.parse("https://calendar.google.com/calendar/render");
  if (!calendarUrl) {
    throw Error("Unable to construct Google Calendar URL");
  }

  calendarUrl.searchParams.set("action", "TEMPLATE");
  calendarUrl.searchParams.set("text", formatCalendarEventTitle(event));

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

const CSS3_NAMED_COLORS: ReadonlyArray<readonly [string, number, number, number]> = [
  ["crimson", 220, 20, 60],
  ["red", 255, 0, 0],
  ["firebrick", 178, 34, 34],
  ["darkred", 139, 0, 0],
  ["indianred", 205, 92, 92],
  ["salmon", 250, 128, 114],
  ["coral", 255, 127, 80],
  ["tomato", 255, 99, 71],
  ["orangered", 255, 69, 0],
  ["darkorange", 255, 140, 0],
  ["chocolate", 210, 105, 30],
  ["sienna", 160, 82, 45],
  ["peru", 205, 133, 63],
  ["orange", 255, 165, 0],
  ["gold", 255, 215, 0],
  ["goldenrod", 218, 165, 32],
  ["yellow", 255, 255, 0],
  ["yellowgreen", 154, 205, 50],
  ["olivedrab", 107, 142, 35],
  ["limegreen", 50, 205, 50],
  ["forestgreen", 34, 139, 34],
  ["green", 0, 128, 0],
  ["seagreen", 46, 139, 87],
  ["mediumseagreen", 60, 179, 113],
  ["teal", 0, 128, 128],
  ["darkcyan", 0, 139, 139],
  ["lightseagreen", 32, 178, 170],
  ["deepskyblue", 0, 191, 255],
  ["dodgerblue", 30, 144, 255],
  ["steelblue", 70, 130, 180],
  ["royalblue", 65, 105, 225],
  ["mediumslateblue", 123, 104, 238],
  ["slateblue", 106, 90, 205],
  ["blue", 0, 0, 255],
  ["navy", 0, 0, 128],
  ["indigo", 75, 0, 130],
  ["rebeccapurple", 102, 51, 153],
  ["blueviolet", 138, 43, 226],
  ["darkorchid", 153, 50, 204],
  ["darkviolet", 148, 0, 211],
  ["purple", 128, 0, 128],
  ["mediumorchid", 186, 85, 211],
  ["mediumvioletred", 199, 21, 133],
  ["deeppink", 255, 20, 147],
  ["hotpink", 255, 105, 180],
  ["dimgray", 105, 105, 105],
  ["slategray", 112, 128, 144],
  ["darkslategray", 47, 79, 79],
];

function parseHexRgb(hexColor: string | null | undefined): [number, number, number] | null {
  if (!hexColor) {
    return null;
  }
  const trimmed = hexColor.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = Number.parseInt(trimmed.charAt(0) + trimmed.charAt(0), 16);
    const g = Number.parseInt(trimmed.charAt(1) + trimmed.charAt(1), 16);
    const b = Number.parseInt(trimmed.charAt(2) + trimmed.charAt(2), 16);
    return [r, g, b];
  }
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
    const r = Number.parseInt(trimmed.slice(0, 2), 16);
    const g = Number.parseInt(trimmed.slice(2, 4), 16);
    const b = Number.parseInt(trimmed.slice(4, 6), 16);
    return [r, g, b];
  }
  return null;
}

export function mapCourseColorToIcsColor(hexColor: string | null | undefined): string | null {
  const rgb = parseHexRgb(hexColor);
  if (!rgb) {
    return null;
  }

  const [r, g, b] = rgb;
  let bestName = CSS3_NAMED_COLORS[0]?.[0] ?? "steelblue";
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const [name, cr, cg, cb] of CSS3_NAMED_COLORS) {
    const dr = r - cr;
    const dg = g - cg;
    const db = b - cb;
    // Weighted Euclidean distance approximates human color perception.
    const distance = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
    if (distance < bestDistance) {
      bestDistance = distance;
      bestName = name;
    }
  }

  return bestName;
}

export function filterCalendarEventsByAge(
  events: readonly CalendarDeadlineEvent[],
  options?: FilterCalendarEventsOptions,
): CalendarDeadlineEvent[] {
  const nowMs = options?.now ?? Date.now();
  const maxOverdueMs = options?.maxOverdueMs ?? ONE_WEEK_MS;
  const minTimestamp = nowMs - maxOverdueMs;

  return events.filter((event) => {
    const timestamp = parseTimestamp(event.dueAt);
    return timestamp !== null && timestamp >= minTimestamp;
  });
}

const CUSTOM_EVENT_UID_PREFIX = "custom-event-";
const CUSTOM_EVENT_UID_SUFFIX = "@modulo7.ucab.edu.ve";

export function formatCustomEventUid(eventId: string): string {
  return `${CUSTOM_EVENT_UID_PREFIX}${eventId}${CUSTOM_EVENT_UID_SUFFIX}`;
}

export function parseCustomEventIdFromUid(uid: string): string | null {
  if (!uid.startsWith(CUSTOM_EVENT_UID_PREFIX) || !uid.endsWith(CUSTOM_EVENT_UID_SUFFIX)) {
    return null;
  }
  const id = uid.slice(CUSTOM_EVENT_UID_PREFIX.length, -CUSTOM_EVENT_UID_SUFFIX.length);
  return id.length > 0 ? id : null;
}

export function isCustomEventUid(uid: string): boolean {
  return parseCustomEventIdFromUid(uid) !== null;
}

/** Returns true when the custom event is not soft-deleted. */
export function isActiveCustomEvent(event: CustomCalendarEvent): boolean {
  return typeof event.deletedAt !== "string" || event.deletedAt.trim().length === 0;
}

/** Returns the latest valid sync timestamp (ms) from updatedAt/deletedAt, or null for legacy events. */
export function getCustomEventTimestampMs(event: CustomCalendarEvent): number | null {
  const updatedMs = parseTimestamp(event.updatedAt);
  const deletedMs = parseTimestamp(event.deletedAt ?? undefined);
  if (updatedMs !== null && deletedMs !== null) {
    return Math.max(updatedMs, deletedMs);
  }
  return updatedMs ?? deletedMs;
}

/** Resolves a conflict between two versions of the same custom event using Last-Write-Wins timestamps. */
export function resolveNewerCustomEvent(
  existing: CustomCalendarEvent,
  incoming: CustomCalendarEvent,
): CustomCalendarEvent {
  const existingMs = getCustomEventTimestampMs(existing);
  const incomingMs = getCustomEventTimestampMs(incoming);

  if (incomingMs !== null && existingMs === null) {
    return incoming;
  }
  if (existingMs !== null && incomingMs === null) {
    return existing;
  }
  if (existingMs !== null && incomingMs !== null) {
    return incomingMs >= existingMs ? incoming : existing;
  }
  return incoming;
}

/** Merges two custom event lists by id, keeping the newer version of each event. */
export function mergeCustomCalendarEvents(
  existing: readonly CustomCalendarEvent[],
  incoming?: readonly CustomCalendarEvent[],
): CustomCalendarEvent[] {
  const merged = new Map<string, CustomCalendarEvent>();
  for (const event of existing) {
    if (event && typeof event.id === "string" && event.id.trim().length > 0) {
      const current = merged.get(event.id);
      merged.set(event.id, current ? resolveNewerCustomEvent(current, event) : event);
    }
  }
  if (Array.isArray(incoming)) {
    for (const event of incoming) {
      if (event && typeof event.id === "string" && event.id.trim().length > 0) {
        const current = merged.get(event.id);
        merged.set(event.id, current ? resolveNewerCustomEvent(current, event) : event);
      }
    }
  }
  return Array.from(merged.values());
}

function compareDuplicateExtractedEvents(
  left: CustomCalendarEvent,
  right: CustomCalendarEvent,
): number {
  const leftMs = getCustomEventTimestampMs(left);
  const rightMs = getCustomEventTimestampMs(right);
  if (leftMs !== null && rightMs === null) {
    return 1;
  }
  if (leftMs === null && rightMs !== null) {
    return -1;
  }
  if (leftMs !== null && rightMs !== null && leftMs !== rightMs) {
    return leftMs - rightMs;
  }
  const leftDescLen = (left.description ?? "").trim().length;
  const rightDescLen = (right.description ?? "").trim().length;
  if (leftDescLen !== rightDescLen) {
    return leftDescLen - rightDescLen;
  }
  const leftTitleLen = left.title.trim().length;
  const rightTitleLen = right.title.trim().length;
  if (leftTitleLen !== rightTitleLen) {
    return leftTitleLen - rightTitleLen;
  }
  return right.id.localeCompare(left.id);
}

/**
 * Finds active extracted custom events that represent the same evaluation from the same
 * `(courseId, fileOrigin, dateKey, weightPercent)` under different IDs (e.g. legacy title-slug
 * ID vs AI-enriched ID) and returns monotonic soft-delete tombstones for the losing duplicates.
 */
export function findDuplicateExtractedEventTombstones(
  events: readonly CustomCalendarEvent[],
  nowMillis: number = Date.now(),
): CustomCalendarEvent[] {
  const groups = new Map<string, CustomCalendarEvent[]>();

  for (const event of events) {
    if (!isActiveCustomEvent(event)) {
      continue;
    }
    if (typeof event.courseId !== "number" || !Number.isInteger(event.courseId) || event.courseId <= 0) {
      continue;
    }
    const fileOrigin = typeof event.fileOrigin === "string" ? event.fileOrigin.trim() : "";
    if (!fileOrigin) {
      continue;
    }
    if (typeof event.weightPercent !== "number" || !Number.isFinite(event.weightPercent)) {
      continue;
    }
    const dateKey = formatUtcMinus4DateInput(event.date);
    if (!dateKey) {
      continue;
    }
    const normalizedWeight = Number(event.weightPercent.toFixed(4));
    const key = `${event.courseId}|${fileOrigin}|${dateKey}|${normalizedWeight}`;
    const bucket = groups.get(key);
    if (bucket) {
      bucket.push(event);
    } else {
      groups.set(key, [event]);
    }
  }

  const tombstones: CustomCalendarEvent[] = [];
  for (const bucket of groups.values()) {
    if (bucket.length <= 1) {
      continue;
    }
    const sorted = [...bucket].sort((left, right) => compareDuplicateExtractedEvents(right, left));
    for (let index = 1; index < sorted.length; index += 1) {
      const duplicate = sorted[index]!;
      const existingMs = getCustomEventTimestampMs(duplicate);
      const nextMs = existingMs !== null && existingMs >= nowMillis ? existingMs + 1 : nowMillis;
      const deletedAt = (Reflect.construct(Date, [nextMs]) as Date).toISOString();
      tombstones.push({
        ...duplicate,
        updatedAt: deletedAt,
        deletedAt,
      });
    }
  }

  return tombstones;
}

export function customEventsToCalendarEvents(
  customEvents: readonly CustomCalendarEvent[],
  options?: CustomEventsToCalendarEventsOptions,
): CalendarDeadlineEvent[] {
  const nowMs = options?.now ?? Date.now();
  const maxOverdueMs = options?.maxOverdueMs ?? ONE_WEEK_MS;
  const minTimestamp = nowMs - maxOverdueMs;

  const items: Array<{ timestamp: number; event: CalendarDeadlineEvent }> = [];

  for (const customEvent of customEvents) {
    if (!isActiveCustomEvent(customEvent)) {
      continue;
    }
    const normalizedDueAt = normalizeDateOnlyToUtcMinus4(customEvent.date);
    const timestamp = parseTimestamp(normalizedDueAt);
    if (timestamp === null || timestamp < minTimestamp) {
      continue;
    }

    const courseId = typeof customEvent.courseId === "number" ? customEvent.courseId : 0;
    const courseName =
      typeof customEvent.courseName === "string" && customEvent.courseName.trim().length > 0
        ? customEvent.courseName.trim()
        : "Evento personal";
    const color =
      typeof customEvent.courseId === "number"
        ? options?.courseColorById?.[customEvent.courseId]
        : undefined;
    const hasWeight =
      typeof customEvent.weightPercent === "number" && Number.isFinite(customEvent.weightPercent);
    const description =
      typeof customEvent.description === "string" && customEvent.description.trim().length > 0
        ? customEvent.description.trim()
        : undefined;

    const fileOrigin =
      typeof customEvent.fileOrigin === "string" && customEvent.fileOrigin.trim().length > 0
        ? customEvent.fileOrigin.trim()
        : customEvent.fileOrigin === null
          ? null
          : undefined;

    const event: CalendarDeadlineEvent = {
      uid: formatCustomEventUid(customEvent.id),
      courseId,
      courseName,
      title: customEvent.title,
      dueAt: normalizedDueAt,
      source: "custom_event",
      ...(hasWeight ? { weightPercent: customEvent.weightPercent as number } : {}),
      ...(description ? { description } : {}),
      ...(fileOrigin !== undefined ? { fileOrigin } : {}),
      ...(color ? { color } : {}),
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

const SHARED_CALENDAR_VERSION = 1;
const SHARED_CALENDAR_START_MARKER = "---M7-CALENDAR-START---";
const SHARED_CALENDAR_END_MARKER = "---M7-CALENDAR-END---";

function normalizeSharedCalendarEventPayload(
  event: SharedCalendarEventPayload,
): SharedCalendarEventPayload {
  return {
    title: event.title.trim(),
    dueAt: normalizeDateOnlyToUtcMinus4(event.dueAt),
    ...(typeof event.description === "string" && event.description.trim().length > 0
      ? { description: event.description.trim() }
      : {}),
    ...(typeof event.weightPercent === "number" && Number.isFinite(event.weightPercent)
      ? { weightPercent: event.weightPercent }
      : event.weightPercent === null
        ? { weightPercent: null }
        : {}),
    ...(typeof event.courseId === "number" ? { courseId: event.courseId } : {}),
    ...(typeof event.courseName === "string" && event.courseName.trim().length > 0
      ? { courseName: event.courseName.trim() }
      : {}),
  };
}

export function serializeSharedCalendarMessage(
  payload: SerializeSharedCalendarMessageInput,
): string {
  const normalizedEvents = payload.events.map(normalizeSharedCalendarEventPayload);
  const calendarName =
    typeof payload.calendarName === "string" && payload.calendarName.trim().length > 0
      ? payload.calendarName.trim()
      : "Calendario compartido";

  const summaryHeader = `${calendarName} (${normalizedEvents.length} ${normalizedEvents.length === 1 ? "evento" : "eventos"})`;
  const summaryLines = normalizedEvents.map((event) => {
    const coursePart = event.courseName ? ` (${event.courseName})` : "";
    const datePart = formatUtcMinus4DateInput(event.dueAt) || event.dueAt;
    const weightPart = typeof event.weightPercent === "number" ? ` [${event.weightPercent}%]` : "";
    return `• ${event.title}${coursePart} — ${datePart}${weightPart}`;
  });

  const blockPayload: SharedCalendarMessagePayload = {
    version: SHARED_CALENDAR_VERSION,
    ...(payload.calendarName && payload.calendarName.trim().length > 0
      ? { calendarName: payload.calendarName.trim() }
      : {}),
    events: normalizedEvents,
  };

  return [
    summaryHeader,
    ...summaryLines,
    "",
    SHARED_CALENDAR_START_MARKER,
    JSON.stringify(blockPayload),
    SHARED_CALENDAR_END_MARKER,
  ].join("\n");
}

export function parseSharedCalendarMessage(
  messageBody: string,
): SharedCalendarMessagePayload | null {
  if (!messageBody) {
    return null;
  }

  const startIdx = messageBody.indexOf(SHARED_CALENDAR_START_MARKER);
  if (startIdx === -1) {
    return null;
  }
  const contentStart = startIdx + SHARED_CALENDAR_START_MARKER.length;
  const endIdx = messageBody.indexOf(SHARED_CALENDAR_END_MARKER, contentStart);
  if (endIdx === -1) {
    return null;
  }

  const rawJson = messageBody.slice(contentStart, endIdx).trim();
  if (!rawJson) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return null;
  }

  if (typeof parsed !== "object" || parsed === null) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  if (record.version !== SHARED_CALENDAR_VERSION || !Array.isArray(record.events)) {
    return null;
  }

  const events: SharedCalendarEventPayload[] = [];
  for (const item of record.events) {
    if (typeof item !== "object" || item === null) {
      return null;
    }
    const evt = item as Record<string, unknown>;
    if (typeof evt.title !== "string" || evt.title.trim().length === 0) {
      return null;
    }
    if (typeof evt.dueAt !== "string" || parseTimestamp(evt.dueAt) === null) {
      return null;
    }
    events.push({
      title: evt.title.trim(),
      dueAt: evt.dueAt,
      ...(typeof evt.description === "string" && evt.description.trim().length > 0
        ? { description: evt.description.trim() }
        : {}),
      ...(typeof evt.weightPercent === "number" && Number.isFinite(evt.weightPercent)
        ? { weightPercent: evt.weightPercent }
        : evt.weightPercent === null
          ? { weightPercent: null }
          : {}),
      ...(typeof evt.courseId === "number" && Number.isFinite(evt.courseId)
        ? { courseId: evt.courseId }
        : {}),
      ...(typeof evt.courseName === "string" && evt.courseName.trim().length > 0
        ? { courseName: evt.courseName.trim() }
        : {}),
    });
  }

  if (events.length === 0) {
    return null;
  }

  return {
    version: SHARED_CALENDAR_VERSION,
    ...(typeof record.calendarName === "string" && record.calendarName.trim().length > 0
      ? { calendarName: record.calendarName.trim() }
      : {}),
    events,
  };
}

export interface CalendarEventWeekGroup {
  key: string;
  label: string;
  events: CalendarDeadlineEvent[];
}

export function formatUtcMinus4DateInput(isoDate: string): string {
  const timestamp = parseTimestamp(isoDate);
  if (timestamp === null) {
    return "";
  }
  const { year, month, day } = getUtcMinus4DateParts(Reflect.construct(Date, [timestamp]) as Date);
  return `${String(year).padStart(4, "0")}-${padTwo(month)}-${padTwo(day)}`;
}

function getUtcMinus4TimeParts(timestampMs: number): {
  hours: number;
  minutes: number;
  seconds: number;
} {
  const shifted = Reflect.construct(Date, [timestampMs - UTC_MINUS_4_OFFSET_MS]) as Date;
  return {
    hours: shifted.getUTCHours(),
    minutes: shifted.getUTCMinutes(),
    seconds: shifted.getUTCSeconds(),
  };
}

/**
 * Extracts `HH:MM` in UTC-4 from an ISO timestamp, returning an empty string
 * when no time is configured (midnight UTC-4) or the date is invalid.
 */
export function formatUtcMinus4TimeInput(isoDate: string): string {
  const timestamp = parseTimestamp(isoDate);
  if (timestamp === null) {
    return "";
  }
  const { hours, minutes, seconds } = getUtcMinus4TimeParts(timestamp);
  if (hours === 0 && minutes === 0 && seconds === 0) {
    return "";
  }
  return `${padTwo(hours)}:${padTwo(minutes)}`;
}

/**
 * Formats a deadline timestamp for cards in `es-VE` (UTC-4): weekday first,
 * followed by the date, and the time at the end only when configured.
 */
export function formatCalendarDueDate(isoDate: string): string {
  const timestamp = parseTimestamp(isoDate);
  if (timestamp === null) {
    return "";
  }
  const dateObj = Reflect.construct(Date, [timestamp]) as Date;
  const dateText = dateObj.toLocaleDateString("es-VE", {
    timeZone: "America/Caracas",
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const formattedDate = dateText.charAt(0).toUpperCase() + dateText.slice(1);
  const { hours, minutes, seconds } = getUtcMinus4TimeParts(timestamp);
  if (hours === 0 && minutes === 0 && seconds === 0) {
    return formattedDate;
  }
  const timeText = dateObj.toLocaleTimeString("es-VE", {
    timeZone: "America/Caracas",
    hour: "numeric",
    minute: "2-digit",
  });
  return `${formattedDate}, ${timeText}`;
}

/**
 * Formats a deadline timestamp concisely for calendar cards in UTC-4,
 * e.g. `Sáb 19 dic • 11:59 PM` (omitting time when unconfigured / midnight).
 */
export function formatCalendarCardDueDate(isoDate: string): string {
  const timestamp = parseTimestamp(isoDate);
  if (timestamp === null) {
    return "";
  }
  const shifted = Reflect.construct(Date, [timestamp - UTC_MINUS_4_OFFSET_MS]) as Date;
  const weekday = SPANISH_SHORT_WEEKDAYS[shifted.getUTCDay()] ?? "";
  const day = shifted.getUTCDate();
  const month = SPANISH_SHORT_MONTHS[shifted.getUTCMonth()] ?? "";
  const datePart = `${weekday} ${day} ${month}`;

  const hours = shifted.getUTCHours();
  const minutes = shifted.getUTCMinutes();
  const seconds = shifted.getUTCSeconds();
  if (hours === 0 && minutes === 0 && seconds === 0) {
    return datePart;
  }
  const period = hours >= 12 ? "PM" : "AM";
  const hour12 = hours % 12 || 12;
  return `${datePart} • ${hour12}:${padTwo(minutes)} ${period}`;
}

function getUtcMinus4CalendarDayMs(timestampMs: number): number {
  const { year, month, day } = getUtcMinus4DateParts(
    Reflect.construct(Date, [timestampMs]) as Date,
  );
  return Date.UTC(year, month - 1, day);
}

function getUtcMinus4MondayMs(timestampMs: number): number {
  const dayUtcMs = getUtcMinus4CalendarDayMs(timestampMs);
  const dayOfWeek = (Reflect.construct(Date, [dayUtcMs]) as Date).getUTCDay();
  const daysSinceMonday = (dayOfWeek + 6) % 7;
  return dayUtcMs - daysSinceMonday * ONE_DAY_MS;
}

export function getCalendarDaysRemaining(dueAt: string, now?: number): number | null {
  const dueTimestamp = parseTimestamp(dueAt);
  if (dueTimestamp === null) {
    return null;
  }
  const nowTimestamp = now ?? Date.now();
  const dueDayMs = getUtcMinus4CalendarDayMs(dueTimestamp);
  const todayMs = getUtcMinus4CalendarDayMs(nowTimestamp);
  return Math.round((dueDayMs - todayMs) / ONE_DAY_MS);
}

export function formatCalendarDaysRemaining(daysRemaining: number): string {
  if (daysRemaining === 0) {
    return "Hoy";
  }
  if (daysRemaining === 1) {
    return "Mañana";
  }
  if (daysRemaining > 1) {
    return `En ${daysRemaining} días`;
  }
  if (daysRemaining === -1) {
    return "Venció hace 1 día";
  }
  return `Venció hace ${Math.abs(daysRemaining)} días`;
}

export function prependCalendarDaysRemaining(
  formattedDate: string,
  isoDate: string,
  now?: number,
): string {
  if (!formattedDate) {
    return "";
  }
  const daysRemaining = getCalendarDaysRemaining(isoDate, now);
  if (daysRemaining === null) {
    return formattedDate;
  }
  return `${formatCalendarDaysRemaining(daysRemaining)} · ${formattedDate}`;
}

export function groupCalendarEventsByWeek(
  events: readonly CalendarDeadlineEvent[],
  now?: number,
): CalendarEventWeekGroup[] {
  const nowTimestamp = now ?? Date.now();
  const currentYear = getUtcMinus4DateParts(Reflect.construct(Date, [nowTimestamp]) as Date).year;
  const currentMondayMs = getUtcMinus4MondayMs(nowTimestamp);

  const groups: CalendarEventWeekGroup[] = [];
  const groupsByKey = new Map<string, CalendarEventWeekGroup>();

  for (const event of events) {
    const dueTimestamp = parseTimestamp(event.dueAt);
    if (dueTimestamp === null) {
      continue;
    }

    const eventMondayMs = getUtcMinus4MondayMs(dueTimestamp);
    const mondayDate = Reflect.construct(Date, [eventMondayMs]) as Date;
    const mondayYear = mondayDate.getUTCFullYear();
    const mondayMonth = mondayDate.getUTCMonth();
    const mondayDay = mondayDate.getUTCDate();
    const key = `${String(mondayYear).padStart(4, "0")}-${padTwo(mondayMonth + 1)}-${padTwo(mondayDay)}`;

    let group = groupsByKey.get(key);
    if (!group) {
      const weekDiff = Math.round((eventMondayMs - currentMondayMs) / ONE_WEEK_MS);
      let label: string;
      if (weekDiff === 0) {
        label = "Esta semana";
      } else if (weekDiff === 1) {
        label = "Próxima semana";
      } else {
        const monthName = SPANISH_MONTHS[mondayMonth] ?? "";
        label =
          mondayYear === currentYear
            ? `Semana del ${mondayDay} de ${monthName}`
            : `Semana del ${mondayDay} de ${monthName} de ${mondayYear}`;
      }

      group = { key, label, events: [] };
      groupsByKey.set(key, group);
      groups.push(group);
    }

    group.events.push(event);
  }

  return groups;
}
