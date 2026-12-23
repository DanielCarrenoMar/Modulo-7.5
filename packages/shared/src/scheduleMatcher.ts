import { formatUtcMinus4DateInput, formatUtcMinus4TimeInput } from "./calendar.ts";
import type { CanvasCourse } from "./types/canvas.ts";
import type {
  CalendarDeadlineEvent,
  MatchedScheduleBlock,
  ScheduleBlock,
} from "./types/domain.ts";

const NUMERIC_TOKEN_REGEX = /\b(\d{4,6})\b/g;
const ACADEMIC_TERM_REGEX = /^20\d{2}[0123]\d$/;

function normalizeCourseTitle(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\b\d{4,6}\b/g, " ")
    .replace(/\b(?:nrc|crn|sec|seccion|sección|grupo|periodo|ucab|presencial|virtual)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STOP_WORDS = new Set(["de", "del", "la", "las", "el", "los", "y", "e", "en", "a", "para", "con"]);

function tokenizeTitle(normalized: string): string[] {
  return normalized
    .split(" ")
    .map((token) => token.trim())
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

function computeTokenSimilarity(a: string, b: string): number {
  if (!a || !b) {
    return 0;
  }
  if (a === b) {
    return 1;
  }
  const tokensA = tokenizeTitle(a);
  const tokensB = tokenizeTitle(b);
  if (tokensA.length === 0 || tokensB.length === 0) {
    return 0;
  }
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let overlap = 0;
  for (const token of setA) {
    if (setB.has(token)) {
      overlap += 1;
    }
  }
  const union = setA.size + setB.size - overlap;
  const jaccard = union > 0 ? overlap / union : 0;
  if (a.includes(b) || b.includes(a)) {
    return Math.max(jaccard, 0.85);
  }
  return jaccard;
}

/**
 * Extracts likely NRC numeric codes (4–6 digits) from a Canvas course's code and name.
 * Deprioritizes 6-digit academic term codes (e.g. "202715") when 4–5 digit candidates exist.
 */
export function extractCourseNrcs(course: Pick<CanvasCourse, "course_code" | "name">): string[] {
  const candidates: string[] = [];
  const sources = [course.course_code ?? "", course.name ?? ""];

  for (const source of sources) {
    const matches = source.matchAll(NUMERIC_TOKEN_REGEX);
    for (const match of matches) {
      const value = match[1];
      if (value && !candidates.includes(value)) {
        candidates.push(value);
      }
    }
  }

  const nonTerm = candidates.filter((value) => !ACADEMIC_TERM_REGEX.test(value));
  const fiveDigit = nonTerm.filter((value) => value.length === 5);
  const others = nonTerm.filter((value) => value.length !== 5);
  const ordered = [...fiveDigit, ...others];

  return ordered.length > 0 ? ordered : candidates;
}

export interface MatchCoursesToScheduleResult {
  matchedBlocks: MatchedScheduleBlock[];
  unmatchedCourses: CanvasCourse[];
  matchedCourseCount: number;
}

/**
 * Links Canvas courses to schedule blocks automatically:
 * 1. Exact NRC match (preferred, unambiguous).
 * 2. Normalized course name similarity fallback if a course exposes no matching NRC.
 */
export function matchCoursesToScheduleBlocks(
  courses: readonly CanvasCourse[],
  blocks: readonly ScheduleBlock[],
): MatchCoursesToScheduleResult {
  if (courses.length === 0 || blocks.length === 0) {
    return {
      matchedBlocks: [],
      unmatchedCourses: [...courses],
      matchedCourseCount: 0,
    };
  }

  const blocksByNrc = new Map<string, ScheduleBlock[]>();
  const normalizedBlocksByNrc = new Map<string, { courseName: string; blocks: ScheduleBlock[] }>();

  for (const block of blocks) {
    const existing = blocksByNrc.get(block.nrc);
    if (existing) {
      existing.push(block);
    } else {
      blocksByNrc.set(block.nrc, [block]);
    }
    if (!normalizedBlocksByNrc.has(block.nrc)) {
      normalizedBlocksByNrc.set(block.nrc, {
        courseName: normalizeCourseTitle(block.courseName),
        blocks: blocksByNrc.get(block.nrc)!,
      });
    }
  }

  const matchedBlocks: MatchedScheduleBlock[] = [];
  const unmatchedCourses: CanvasCourse[] = [];
  const matchedCourseIds = new Set<number>();
  const seenBlockKeys = new Set<string>();

  const pushMatched = (
    course: CanvasCourse,
    courseBlocks: readonly ScheduleBlock[],
    matchSource: "nrc" | "name",
  ) => {
    matchedCourseIds.add(course.id);
    for (const block of courseBlocks) {
      const key = `${course.id}:${block.id}`;
      if (!seenBlockKeys.has(key)) {
        seenBlockKeys.add(key);
        matchedBlocks.push({
          ...block,
          courseId: course.id,
          canvasCourseName: course.name,
          matchSource,
        });
      }
    }
  };

  for (const course of courses) {
    const candidateNrcs = extractCourseNrcs(course);
    let matchedByNrc = false;
    for (const nrc of candidateNrcs) {
      const found = blocksByNrc.get(nrc);
      if (found && found.length > 0) {
        pushMatched(course, found, "nrc");
        matchedByNrc = true;
        break;
      }
    }
    if (matchedByNrc) {
      continue;
    }

    // Fallback: match by normalized course title similarity.
    const normalizedCourseName = normalizeCourseTitle(course.name);
    let bestScore = 0;
    let bestNrc: string | null = null;
    let secondBestScore = 0;

    for (const [nrc, entry] of normalizedBlocksByNrc.entries()) {
      const score = computeTokenSimilarity(normalizedCourseName, entry.courseName);
      if (score > bestScore) {
        secondBestScore = bestScore;
        bestScore = score;
        bestNrc = nrc;
      } else if (score > secondBestScore) {
        secondBestScore = score;
      }
    }

    // Require strong similarity to avoid false matches between unrelated sections.
    if (bestNrc && bestScore >= 0.72) {
      pushMatched(course, normalizedBlocksByNrc.get(bestNrc)!.blocks, "name");
    } else {
      unmatchedCourses.push(course);
    }
  }

  matchedBlocks.sort(
    (a, b) =>
      a.dayOfWeek - b.dayOfWeek ||
      a.startMinutes - b.startMinutes ||
      a.courseName.localeCompare(b.courseName, "es"),
  );

  return {
    matchedBlocks,
    unmatchedCourses,
    matchedCourseCount: matchedCourseIds.size,
  };
}

export interface ResolvedScheduleMetadata {
  startTime: string;
  endTime: string;
  room: string | null;
  nrc: string;
  courseName: string;
  professor: string | null;
}

/**
 * Resolves the first matching schedule block metadata for a course on a specific calendar date ("YYYY-MM-DD").
 * Returns null if the course has no class on that weekday or no schedule blocks match.
 */
export function resolveScheduleBlockForCourseDate(
  course: CanvasCourse,
  dateInput: string,
  blocks: readonly ScheduleBlock[],
): ResolvedScheduleMetadata | null {
  if (blocks.length === 0) {
    return null;
  }
  const dateMatch = dateInput.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!dateMatch) {
    return null;
  }
  const { matchedBlocks } = matchCoursesToScheduleBlocks([course], blocks);
  if (matchedBlocks.length === 0) {
    return null;
  }

  const year = Number.parseInt(dateMatch[1]!, 10);
  const month = Number.parseInt(dateMatch[2]!, 10);
  const day = Number.parseInt(dateMatch[3]!, 10);
  const jsDay = new Date(year, month - 1, day).getDay(); // 0=Sun..6=Sat
  const dayOfWeek = jsDay === 0 ? 7 : jsDay;

  const sameDayBlock = [...matchedBlocks]
    .sort((a, b) => a.startMinutes - b.startMinutes)
    .find((block) => block.dayOfWeek === dayOfWeek);

  if (!sameDayBlock) {
    return null;
  }

  return {
    startTime: sameDayBlock.startTime,
    endTime: sameDayBlock.endTime,
    room: sameDayBlock.room,
    nrc: sameDayBlock.nrc,
    courseName: sameDayBlock.canvasCourseName || sameDayBlock.courseName,
    professor: sameDayBlock.professor,
  };
}

/**
 * Resolves the scheduled start time ("HH:MM") for a course on a specific calendar date ("YYYY-MM-DD").
 * Returns `exactDayStartTime` when the course has a class on that weekday, and `earliestStartTime`
 * as the course's earliest class start time across the week (or null if the course is not in the schedule).
 */
export function resolveScheduleTimeForCourseDate(
  course: CanvasCourse,
  dateInput: string,
  blocks: readonly ScheduleBlock[],
): { exactDayStartTime: string | null; earliestStartTime: string | null } {
  if (blocks.length === 0) {
    return { exactDayStartTime: null, earliestStartTime: null };
  }
  const { matchedBlocks } = matchCoursesToScheduleBlocks([course], blocks);
  if (matchedBlocks.length === 0) {
    return { exactDayStartTime: null, earliestStartTime: null };
  }

  const byEarliest = [...matchedBlocks].sort((a, b) => a.startMinutes - b.startMinutes);
  const earliestStartTime = byEarliest[0]?.startTime ?? null;

  const dateMatch = dateInput.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!dateMatch) {
    return { exactDayStartTime: null, earliestStartTime };
  }
  const year = Number.parseInt(dateMatch[1]!, 10);
  const month = Number.parseInt(dateMatch[2]!, 10);
  const day = Number.parseInt(dateMatch[3]!, 10);
  const jsDay = new Date(year, month - 1, day).getDay(); // 0=Sun..6=Sat
  const dayOfWeek = jsDay === 0 ? 7 : jsDay;

  const sameDayBlocks = byEarliest.filter((block) => block.dayOfWeek === dayOfWeek);
  return {
    exactDayStartTime: sameDayBlocks[0]?.startTime ?? null,
    earliestStartTime,
  };
}

/**
 * Fills in scheduled class start times for custom calendar events that have no explicit
 * time configured (date-only or midnight UTC-4). Preserves Canvas events and any custom
 * event that already has a non-midnight time set.
 */
export function applyScheduleTimesToCalendarEvents(
  events: readonly CalendarDeadlineEvent[],
  courses: readonly CanvasCourse[],
  blocks: readonly ScheduleBlock[],
): CalendarDeadlineEvent[] {
  if (events.length === 0 || blocks.length === 0) {
    return [...events];
  }

  const courseById = new Map<number, CanvasCourse>();
  for (const course of courses) {
    courseById.set(course.id, course);
  }

  return events.map((event) => {
    if (event.source !== "custom_event" || event.courseId <= 0) {
      return event;
    }
    if (formatUtcMinus4TimeInput(event.dueAt).length > 0) {
      return event;
    }
    const dateInput = formatUtcMinus4DateInput(event.dueAt);
    if (!dateInput) {
      return event;
    }
    const course: CanvasCourse = courseById.get(event.courseId) ?? {
      id: event.courseId,
      name: event.courseName,
      course_code: "",
    };
    const { exactDayStartTime } = resolveScheduleTimeForCourseDate(course, dateInput, blocks);
    if (!exactDayStartTime) {
      return event;
    }
    return {
      ...event,
      dueAt: `${dateInput}T${exactDayStartTime}:00-04:00`,
    };
  });
}
