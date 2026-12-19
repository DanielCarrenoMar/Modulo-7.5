import {
  toBase20,
  type CanvasAnnouncement,
  type CanvasAssignment,
  type CanvasCourse,
  type CanvasUserProfile,
} from "@modulo7/shared";
import type { CanvasConversation } from "../../lib/canvas/canvasRepository.ts";
import { resolveCourseColor } from "../../lib/domain/courseVisuals.ts";

export const WRAPPED_WINDOW_DAYS = 365;
const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const MS_PER_WEEK = 7 * MS_PER_DAY;
const MAX_CANDIDATE_COURSES = 25;

export type TimeOfDaySlotId = "dawn" | "morning" | "afternoon" | "night";

export type ArchetypeId =
  | "night-owl"
  | "clutch-sprinter"
  | "master-planner"
  | "honor-scholar"
  | "steady-marathoner"
  | "campus-explorer";

export interface WrappedTimeSlotStat {
  id: TimeOfDaySlotId;
  label: string;
  rangeLabel: string;
  count: number;
  percentage: number;
}

export interface WrappedWeekdayStat {
  /** 0 = Lun, ..., 6 = Dom */
  index: number;
  shortLabel: string;
  label: string;
  count: number;
}

export interface WrappedMonthStat {
  /** YYYY-MM */
  key: string;
  shortLabel: string;
  label: string;
  submissions: number;
  isPeak: boolean;
}

export interface WrappedCourseHighlight {
  id: number;
  name: string;
  courseCode: string;
  color: string;
  termName: string | null;
  submissionsCount: number;
  gradedCount: number;
  averageBase20: number | null;
  announcementsCount: number;
  activityScore: number;
}

export interface WrappedEvaluationHighlight {
  assignmentId: number;
  assignmentName: string;
  courseId: number;
  courseName: string;
  courseColor: string;
  scoreBase20: number;
  gradedAt: string | null;
}

export interface WrappedSubmissionTimingHighlight {
  assignmentId: number;
  assignmentName: string;
  courseName: string;
  courseColor: string;
  marginMinutes: number;
  formattedMargin: string;
  submittedAt: string;
}

export interface WrappedArchetype {
  id: ArchetypeId;
  title: string;
  tagline: string;
  description: string;
  traits: string[];
  accentFrom: string;
  accentTo: string;
}

export interface WrappedSummary {
  generatedAt: string;
  windowStartIso: string;
  windowEndIso: string;
  periodLabel: string;
  yearLabel: string;
  studentName: string;
  studentShortName: string;
  coursesCount: number;
  terms: string[];
  totalAssignmentsInYear: number;
  totalSubmissions: number;
  totalQuizzesCompleted: number;
  onTimeCount: number;
  lateCount: number;
  onTimeRate: number | null;
  gradedCount: number;
  averageBase20: number | null;
  highGradesCount: number;
  perfectScoresCount: number;
  beatClassMeanCount: number;
  beatClassMeanTotal: number;
  bestEvaluation: WrappedEvaluationHighlight | null;
  topCourses: WrappedCourseHighlight[];
  monthlyActivity: WrappedMonthStat[];
  peakMonth: WrappedMonthStat | null;
  weekdayActivity: WrappedWeekdayStat[];
  favoriteWeekday: WrappedWeekdayStat | null;
  timeOfDay: WrappedTimeSlotStat[];
  dominantTimeOfDay: WrappedTimeSlotStat | null;
  longestActiveWeekStreak: number;
  closestToDeadline: WrappedSubmissionTimingHighlight | null;
  earliestSubmission: WrappedSubmissionTimingHighlight | null;
  announcementsCount: number;
  conversationsCount: number;
  messagesExchangedCount: number;
  archetype: WrappedArchetype;
  hasActivity: boolean;
}

export interface BuildWrappedInput {
  profile: CanvasUserProfile | null;
  courses: readonly CanvasCourse[];
  assignmentsByCourse: Readonly<Record<number, readonly CanvasAssignment[]>>;
  announcements: readonly CanvasAnnouncement[];
  conversations: readonly CanvasConversation[];
  customColors?: Record<string, string>;
  localColors?: Readonly<Record<string, string>>;
  now?: Date;
}

const MONTH_SHORT_ES = [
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

const MONTH_FULL_ES = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
] as const;

const WEEKDAYS_ES: ReadonlyArray<{ shortLabel: string; label: string }> = [
  { shortLabel: "Lun", label: "Lunes" },
  { shortLabel: "Mar", label: "Martes" },
  { shortLabel: "Mié", label: "Miércoles" },
  { shortLabel: "Jue", label: "Jueves" },
  { shortLabel: "Vie", label: "Viernes" },
  { shortLabel: "Sáb", label: "Sábado" },
  { shortLabel: "Dom", label: "Domingo" },
];

const TIME_SLOTS_META: ReadonlyArray<{
  id: TimeOfDaySlotId;
  label: string;
  rangeLabel: string;
}> = [
  { id: "dawn", label: "Madrugada", rangeLabel: "00:00 – 05:59" },
  { id: "morning", label: "Mañana", rangeLabel: "06:00 – 11:59" },
  { id: "afternoon", label: "Tarde", rangeLabel: "12:00 – 17:59" },
  { id: "night", label: "Noche", rangeLabel: "18:00 – 23:59" },
];

function parseTimestamp(value: string | null | undefined): number | null {
  if (!value) {
    return null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function getWrappedWindow(now: Date = new Date()): {
  windowStartMs: number;
  windowEndMs: number;
  windowStartDate: Date;
  windowEndDate: Date;
} {
  const windowEndMs = now.getTime();
  const windowStartMs = windowEndMs - WRAPPED_WINDOW_DAYS * MS_PER_DAY;
  return {
    windowStartMs,
    windowEndMs,
    windowStartDate: new Date(windowStartMs),
    windowEndDate: new Date(windowEndMs),
  };
}

function isInWindow(timestampMs: number | null, startMs: number, endMs: number): boolean {
  return timestampMs !== null && timestampMs >= startMs && timestampMs <= endMs;
}

function getCourseEffectiveBounds(course: CanvasCourse): {
  startMs: number | null;
  endMs: number | null;
} {
  const startMs = parseTimestamp(course.start_at) ?? parseTimestamp(course.term?.start_at);
  const endMs = parseTimestamp(course.end_at) ?? parseTimestamp(course.term?.end_at);
  return { startMs, endMs };
}

/**
 * Selects courses that could plausibly belong to the last 365 days, avoiding
 * unnecessary Canvas API requests on courses from several years ago.
 */
export function selectCandidateCoursesForLastYear(
  courses: readonly CanvasCourse[],
  now: Date = new Date(),
): CanvasCourse[] {
  const { windowStartMs, windowEndMs } = getWrappedWindow(now);
  const seenIds = new Set<number>();
  const uniqueCourses: CanvasCourse[] = [];

  for (const course of courses) {
    if (!course || typeof course.id !== "number" || seenIds.has(course.id)) {
      continue;
    }
    if (course.workflow_state === "deleted" || course.workflow_state === "unpublished") {
      continue;
    }
    seenIds.add(course.id);
    uniqueCourses.push(course);
  }

  const scored = uniqueCourses
    .map((course) => {
      const { startMs, endMs } = getCourseEffectiveBounds(course);
      // Skip courses strictly ended before the last-year window (with 30-day grace buffer for late grading).
      const graceBufferMs = 30 * MS_PER_DAY;
      if (endMs !== null && endMs < windowStartMs - graceBufferMs) {
        return null;
      }
      // Skip courses scheduled far in the future.
      if (startMs !== null && startMs > windowEndMs + graceBufferMs) {
        return null;
      }
      // If a completed course has no dates at all, only keep it if it's a favorite or we have few courses.
      const hasKnownOverlap =
        (startMs !== null && startMs <= windowEndMs) || (endMs !== null && endMs >= windowStartMs);
      const priorityScore =
        (course.is_favorite ? 1_000 : 0) +
        (hasKnownOverlap ? 500 : 0) +
        (course.workflow_state === "available" ? 200 : 0) +
        ((endMs ?? startMs ?? 0) / MS_PER_DAY) * 0.001;

      return { course, priorityScore };
    })
    .filter((entry): entry is { course: CanvasCourse; priorityScore: number } => entry !== null);

  scored.sort((a, b) => b.priorityScore - a.priorityScore);
  return scored.slice(0, MAX_CANDIDATE_COURSES).map((entry) => entry.course);
}

export function formatLeadTimeMargin(marginMinutes: number): string {
  const rounded = Math.max(1, Math.round(marginMinutes));
  if (rounded < 60) {
    return `${rounded} min antes`;
  }
  const hours = Math.floor(rounded / 60);
  const remainingMinutes = rounded % 60;
  if (hours < 24) {
    return remainingMinutes > 0 ? `${hours} h ${remainingMinutes} min antes` : `${hours} h antes`;
  }
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  if (days < 14) {
    return remainingHours > 0
      ? `${days} ${days === 1 ? "día" : "días"} y ${remainingHours} h antes`
      : `${days} ${days === 1 ? "día" : "días"} antes`;
  }
  return `${days} días antes`;
}

function getTimeOfDaySlot(hour: number): TimeOfDaySlotId {
  if (hour >= 0 && hour < 6) {
    return "dawn";
  }
  if (hour >= 6 && hour < 12) {
    return "morning";
  }
  if (hour >= 12 && hour < 18) {
    return "afternoon";
  }
  return "night";
}

function buildRollingMonthBuckets(now: Date): Array<{
  key: string;
  shortLabel: string;
  label: string;
  submissions: number;
}> {
  const buckets: Array<{
    key: string;
    shortLabel: string;
    label: string;
    submissions: number;
  }> = [];

  const endYear = now.getFullYear();
  const endMonth = now.getMonth();

  for (let offset = 11; offset >= 0; offset -= 1) {
    const date = new Date(endYear, endMonth - offset, 1);
    const year = date.getFullYear();
    const monthIndex = date.getMonth();
    const key = `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
    const shortMonth = MONTH_SHORT_ES[monthIndex] ?? "";
    const fullMonth = MONTH_FULL_ES[monthIndex] ?? "";
    buckets.push({
      key,
      shortLabel: shortMonth.charAt(0).toUpperCase() + shortMonth.slice(1),
      label: `${fullMonth} ${year}`,
      submissions: 0,
    });
  }

  return buckets;
}

function getMondayWeekIndex(timestampMs: number): number {
  const date = new Date(timestampMs);
  const localMidnight = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const jsDay = localMidnight.getDay(); // 0=Sun..6=Sat
  const daysFromMonday = (jsDay + 6) % 7;
  localMidnight.setDate(localMidnight.getDate() - daysFromMonday);
  return Math.floor(localMidnight.getTime() / MS_PER_WEEK);
}

function computeLongestWeekStreak(timestamps: readonly number[]): number {
  if (timestamps.length === 0) {
    return 0;
  }
  const uniqueWeeks = Array.from(new Set(timestamps.map(getMondayWeekIndex))).sort((a, b) => a - b);
  let longest = 1;
  let current = 1;
  for (let i = 1; i < uniqueWeeks.length; i += 1) {
    const prev = uniqueWeeks[i - 1];
    const curr = uniqueWeeks[i];
    if (prev !== undefined && curr !== undefined && curr - prev === 1) {
      current += 1;
      if (current > longest) {
        longest = current;
      }
    } else {
      current = 1;
    }
  }
  return longest;
}

function resolveStudentNames(profile: CanvasUserProfile | null): {
  fullName: string;
  shortName: string;
} {
  const rawFull = profile?.name?.trim() || profile?.short_name?.trim() || "Estudiante";
  const rawShort = profile?.short_name?.trim() || rawFull.split(/\s+/)[0] || "Estudiante";
  return { fullName: rawFull, shortName: rawShort };
}

function resolveAnnouncementCourseId(announcement: CanvasAnnouncement): number | null {
  if (announcement.context_code) {
    const match = /^course_(\d+)$/.exec(announcement.context_code);
    if (match?.[1]) {
      return Number(match[1]);
    }
  }
  if (announcement.html_url) {
    const match = /\/courses\/(\d+)\//.exec(announcement.html_url);
    if (match?.[1]) {
      return Number(match[1]);
    }
  }
  return null;
}

function determineArchetype(params: {
  totalSubmissions: number;
  averageBase20: number | null;
  gradedCount: number;
  onTimeRate: number | null;
  nightAndDawnRatio: number;
  clutchRatio: number;
  earlyBirdRatio: number;
  activeMonthsCount: number;
  longestActiveWeekStreak: number;
}): WrappedArchetype {
  const {
    totalSubmissions,
    averageBase20,
    gradedCount,
    onTimeRate,
    nightAndDawnRatio,
    clutchRatio,
    earlyBirdRatio,
    activeMonthsCount,
    longestActiveWeekStreak,
  } = params;

  if (totalSubmissions === 0 && gradedCount === 0) {
    return {
      id: "campus-explorer",
      title: "Explorador del Campus",
      tagline: "Un año listo para despegar",
      description:
        "Recorriste tus materias en Módulo 7 y dejaste el terreno preparado para lo que viene.",
      traits: ["En modo observación", "Base organizada", "Listo para el próximo reto"],
      accentFrom: "#0EA5E9",
      accentTo: "#6366F1",
    };
  }

  if (averageBase20 !== null && averageBase20 >= 17.5 && gradedCount >= 3) {
    return {
      id: "honor-scholar",
      title: "Mente Brillante",
      tagline: "Precisión académica de alto nivel",
      description:
        "Tus calificaciones hablan por sí solas: mantuviste un promedio sobresaliente a lo largo del año.",
      traits: [
        `Promedio ${averageBase20.toFixed(1)} / 20`,
        onTimeRate !== null && onTimeRate >= 85 ? "Puntualidad élite" : "Alto impacto",
        longestActiveWeekStreak >= 4
          ? `Racha de ${longestActiveWeekStreak} semanas`
          : "Consistencia",
      ],
      accentFrom: "#F59E0B",
      accentTo: "#EC4899",
    };
  }

  if (totalSubmissions >= 3 && nightAndDawnRatio >= 0.5) {
    return {
      id: "night-owl",
      title: "Búho Nocturno",
      tagline: "Cuando el campus duerme, tú entregas",
      description:
        "La mayoría de tus entregas sucedieron de noche o de madrugada. Tu mejor inspiración llega sin distracciones.",
      traits: [
        `${Math.round(nightAndDawnRatio * 100)}% entregas nocturnas`,
        `${totalSubmissions} entregas en el año`,
        onTimeRate !== null && onTimeRate >= 80 ? "Nocturno pero puntual" : "Adrenalina nocturna",
      ],
      accentFrom: "#4F46E5",
      accentTo: "#9333EA",
    };
  }

  if (totalSubmissions >= 3 && clutchRatio >= 0.35) {
    return {
      id: "clutch-sprinter",
      title: "Rayo de Último Minuto",
      tagline: "Vives al filo del reloj y siempre llegas",
      description:
        "La presión del contador saca tu mejor versión. Sabes cerrar entregas justo antes de que expire el plazo.",
      traits: [
        "Experto bajo presión",
        `${totalSubmissions} entregas completadas`,
        onTimeRate !== null ? `${onTimeRate}% a tiempo` : "Cierre de infarto",
      ],
      accentFrom: "#F97316",
      accentTo: "#EF4444",
    };
  }

  if (
    totalSubmissions >= 3 &&
    earlyBirdRatio >= 0.45 &&
    (onTimeRate === null || onTimeRate >= 85)
  ) {
    return {
      id: "master-planner",
      title: "Planificador Maestro",
      tagline: "Siempre un paso adelante del calendario",
      description:
        "Entregas con margen de sobra y casi nunca dejas que el reloj te alcance. Organización en estado puro.",
      traits: [
        onTimeRate !== null ? `${onTimeRate}% entregas a tiempo` : "Entregas anticipadas",
        "Cero pánico de cierre",
        `${activeMonthsCount} meses activos`,
      ],
      accentFrom: "#10B981",
      accentTo: "#0EA5E9",
    };
  }

  return {
    id: "steady-marathoner",
    title: "Maratonista Constante",
    tagline: "Ritmo firme de principio a fin",
    description:
      "Semana tras semana mantuviste el pulso del semestre sin soltar el acelerador. La constancia fue tu mayor ventaja.",
    traits: [
      `${totalSubmissions} entregas en el año`,
      `${activeMonthsCount} ${activeMonthsCount === 1 ? "mes activo" : "meses activos"}`,
      longestActiveWeekStreak >= 2
        ? `Racha de ${longestActiveWeekStreak} semanas`
        : "Paso constante",
    ],
    accentFrom: "#06B6D4",
    accentTo: "#3B82F6",
  };
}

export function buildWrappedSummary(input: BuildWrappedInput): WrappedSummary {
  const now = input.now ?? new Date();
  const { windowStartMs, windowEndMs, windowStartDate, windowEndDate } = getWrappedWindow(now);
  const { fullName: studentName, shortName: studentShortName } = resolveStudentNames(input.profile);

  const startMonthShort = MONTH_SHORT_ES[windowStartDate.getMonth()] ?? "";
  const endMonthShort = MONTH_SHORT_ES[windowEndDate.getMonth()] ?? "";
  const periodLabel = `${startMonthShort} ${windowStartDate.getFullYear()} – ${endMonthShort} ${windowEndDate.getFullYear()}`;
  const yearLabel =
    windowStartDate.getFullYear() === windowEndDate.getFullYear()
      ? String(windowEndDate.getFullYear())
      : `${windowStartDate.getFullYear()}–${windowEndDate.getFullYear()}`;

  const courseById = new Map<number, CanvasCourse>();
  for (const course of input.courses) {
    if (course && typeof course.id === "number") {
      courseById.set(course.id, course);
    }
  }

  // Announcements in last year
  const announcementsCountByCourse = new Map<number, number>();
  let announcementsCount = 0;
  for (const announcement of input.announcements) {
    const postedMs =
      parseTimestamp(announcement.posted_at) ?? parseTimestamp(announcement.delayed_post_at);
    if (!isInWindow(postedMs, windowStartMs, windowEndMs)) {
      continue;
    }
    announcementsCount += 1;
    const courseId = resolveAnnouncementCourseId(announcement);
    if (courseId !== null) {
      announcementsCountByCourse.set(courseId, (announcementsCountByCourse.get(courseId) ?? 0) + 1);
    }
  }

  // Rolling 12 months map
  const monthBuckets = buildRollingMonthBuckets(now);
  const monthBucketByKey = new Map(monthBuckets.map((bucket) => [bucket.key, bucket]));

  // Weekday & time-of-day counters
  const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];
  const timeSlotCounts: Record<TimeOfDaySlotId, number> = {
    dawn: 0,
    morning: 0,
    afternoon: 0,
    night: 0,
  };

  let totalAssignmentsInYear = 0;
  let totalSubmissions = 0;
  let totalQuizzesCompleted = 0;
  let onTimeCount = 0;
  let lateCount = 0;
  let gradedCount = 0;
  let gradedBase20Sum = 0;
  let highGradesCount = 0;
  let perfectScoresCount = 0;
  let beatClassMeanCount = 0;
  let beatClassMeanTotal = 0;
  let nightAndDawnSubmissions = 0;
  let clutchSubmissions = 0;
  let earlyBirdSubmissions = 0;

  let bestEvaluation: WrappedEvaluationHighlight | null = null;
  let closestToDeadline: WrappedSubmissionTimingHighlight | null = null;
  let earliestSubmission: WrappedSubmissionTimingHighlight | null = null;
  const submissionTimestamps: number[] = [];

  const activeCourseIds = new Set<number>();
  const courseStatsById = new Map<
    number,
    {
      submissionsCount: number;
      gradedCount: number;
      base20Sum: number;
    }
  >();

  // First include courses whose dates overlap the last year window or are active favorites
  for (const course of input.courses) {
    const { startMs, endMs } = getCourseEffectiveBounds(course);
    const overlapsWindow =
      (startMs !== null && endMs !== null && startMs <= windowEndMs && endMs >= windowStartMs) ||
      (startMs !== null && endMs === null && startMs <= windowEndMs) ||
      (startMs === null && endMs !== null && endMs >= windowStartMs) ||
      (startMs === null && endMs === null && course.workflow_state === "available");

    if (overlapsWindow) {
      activeCourseIds.add(course.id);
    }
  }

  for (const [rawCourseId, assignments] of Object.entries(input.assignmentsByCourse)) {
    const courseId = Number(rawCourseId);
    const course = courseById.get(courseId);
    const courseName = course?.name ?? `Materia #${courseId}`;
    const courseColor = resolveCourseColor(courseId, input.customColors, input.localColors);

    for (const assignment of assignments) {
      const dueMs = parseTimestamp(assignment.due_at);
      const submission = assignment.submission;
      const submittedMs = parseTimestamp(submission?.submitted_at);
      const gradedMs = parseTimestamp(submission?.graded_at);

      const assignmentInWindow =
        isInWindow(submittedMs, windowStartMs, windowEndMs) ||
        isInWindow(gradedMs, windowStartMs, windowEndMs) ||
        isInWindow(dueMs, windowStartMs, windowEndMs);

      if (!assignmentInWindow) {
        continue;
      }

      activeCourseIds.add(courseId);
      totalAssignmentsInYear += 1;

      const stats = courseStatsById.get(courseId) ?? {
        submissionsCount: 0,
        gradedCount: 0,
        base20Sum: 0,
      };
      courseStatsById.set(courseId, stats);

      // Process submission within the last year
      const hasSubmissionInWindow =
        submittedMs !== null && isInWindow(submittedMs, windowStartMs, windowEndMs);

      if (hasSubmissionInWindow) {
        totalSubmissions += 1;
        stats.submissionsCount += 1;
        submissionTimestamps.push(submittedMs);

        if (assignment.is_quiz_assignment || assignment.submission_types?.includes("online_quiz")) {
          totalQuizzesCompleted += 1;
        }

        const isLate = Boolean(submission?.late) || (dueMs !== null && submittedMs > dueMs);
        if (isLate) {
          lateCount += 1;
        } else {
          onTimeCount += 1;
        }

        const submittedDate = new Date(submittedMs);
        const monthKey = `${submittedDate.getFullYear()}-${String(submittedDate.getMonth() + 1).padStart(2, "0")}`;
        const bucket = monthBucketByKey.get(monthKey);
        if (bucket) {
          bucket.submissions += 1;
        }

        const weekdayIndex = (submittedDate.getDay() + 6) % 7; // 0=Mon..6=Sun
        weekdayCounts[weekdayIndex] = (weekdayCounts[weekdayIndex] ?? 0) + 1;

        const hour = submittedDate.getHours();
        const slot = getTimeOfDaySlot(hour);
        timeSlotCounts[slot] += 1;
        if (hour >= 21 || hour < 5) {
          nightAndDawnSubmissions += 1;
        }

        if (dueMs !== null && submittedMs <= dueMs) {
          const marginMinutes = (dueMs - submittedMs) / MS_PER_MINUTE;
          if (marginMinutes >= 0 && marginMinutes <= 180) {
            clutchSubmissions += 1;
          }
          if (marginMinutes >= 24 * 60) {
            earlyBirdSubmissions += 1;
          }

          if (
            marginMinutes >= 1 &&
            (closestToDeadline === null || marginMinutes < closestToDeadline.marginMinutes)
          ) {
            closestToDeadline = {
              assignmentId: assignment.id,
              assignmentName: assignment.name,
              courseName,
              courseColor,
              marginMinutes,
              formattedMargin: formatLeadTimeMargin(marginMinutes),
              submittedAt: submission?.submitted_at ?? submittedDate.toISOString(),
            };
          }

          if (
            marginMinutes >= 60 &&
            (earliestSubmission === null || marginMinutes > earliestSubmission.marginMinutes)
          ) {
            earliestSubmission = {
              assignmentId: assignment.id,
              assignmentName: assignment.name,
              courseName,
              courseColor,
              marginMinutes,
              formattedMargin: formatLeadTimeMargin(marginMinutes),
              submittedAt: submission?.submitted_at ?? submittedDate.toISOString(),
            };
          }
        }
      }

      // Process grades in base 20 within the last year
      const gradeTimestampMs = gradedMs ?? submittedMs ?? dueMs;
      const hasGradeInWindow =
        submission != null &&
        submission.score != null &&
        (submission.workflow_state === "graded" || gradedMs !== null) &&
        isInWindow(gradeTimestampMs, windowStartMs, windowEndMs);

      if (hasGradeInWindow) {
        const base20 = toBase20(submission.score, assignment.points_possible);
        if (base20 !== null) {
          gradedCount += 1;
          gradedBase20Sum += base20;
          stats.gradedCount += 1;
          stats.base20Sum += base20;

          if (base20 >= 18) {
            highGradesCount += 1;
          }
          if (base20 >= 19.5) {
            perfectScoresCount += 1;
          }

          if (
            assignment.score_statistics &&
            Number.isFinite(assignment.score_statistics.mean) &&
            submission.score !== null
          ) {
            beatClassMeanTotal += 1;
            if (submission.score > assignment.score_statistics.mean) {
              beatClassMeanCount += 1;
            }
          }

          if (bestEvaluation === null || base20 > bestEvaluation.scoreBase20) {
            bestEvaluation = {
              assignmentId: assignment.id,
              assignmentName: assignment.name,
              courseId,
              courseName,
              courseColor,
              scoreBase20: base20,
              gradedAt: submission.graded_at,
            };
          }
        }
      }
    }
  }

  // Also include any course that had announcements in window
  for (const courseId of announcementsCountByCourse.keys()) {
    if (courseById.has(courseId)) {
      activeCourseIds.add(courseId);
    }
  }

  // Conversations in last year
  let conversationsCount = 0;
  let messagesExchangedCount = 0;
  for (const conversation of input.conversations) {
    const lastMessageMs =
      parseTimestamp(conversation.last_message_at) ??
      parseTimestamp(conversation.last_authored_message_at);
    if (!isInWindow(lastMessageMs, windowStartMs, windowEndMs)) {
      continue;
    }
    conversationsCount += 1;
    messagesExchangedCount += Math.max(1, conversation.message_count ?? 1);
  }

  // Terms list
  const termSet = new Set<string>();
  const topCoursesAll: WrappedCourseHighlight[] = [];
  for (const courseId of activeCourseIds) {
    const course = courseById.get(courseId);
    if (!course) {
      continue;
    }
    if (course.term?.name) {
      termSet.add(course.term.name);
    }
    const stats = courseStatsById.get(courseId);
    const submissionsCount = stats?.submissionsCount ?? 0;
    const courseGradedCount = stats?.gradedCount ?? 0;
    const courseAnnouncements = announcementsCountByCourse.get(courseId) ?? 0;
    const courseAvg = stats && stats.gradedCount > 0 ? stats.base20Sum / stats.gradedCount : null;
    const activityScore = submissionsCount * 3 + courseGradedCount * 2 + courseAnnouncements;

    topCoursesAll.push({
      id: course.id,
      name: course.name,
      courseCode: course.course_code,
      color: resolveCourseColor(course.id, input.customColors, input.localColors),
      termName: course.term?.name ?? null,
      submissionsCount,
      gradedCount: courseGradedCount,
      averageBase20: courseAvg,
      announcementsCount: courseAnnouncements,
      activityScore,
    });
  }

  topCoursesAll.sort((a, b) => {
    if (b.activityScore !== a.activityScore) {
      return b.activityScore - a.activityScore;
    }
    if (b.submissionsCount !== a.submissionsCount) {
      return b.submissionsCount - a.submissionsCount;
    }
    return a.name.localeCompare(b.name, "es");
  });

  // Finalize monthly stats
  const maxMonthSubmissions = monthBuckets.reduce(
    (max, item) => (item.submissions > max ? item.submissions : max),
    0,
  );
  let peakAssigned = false;
  const monthlyActivity: WrappedMonthStat[] = monthBuckets.map((bucket) => {
    const isPeak =
      maxMonthSubmissions > 0 && bucket.submissions === maxMonthSubmissions && !peakAssigned;
    if (isPeak) {
      peakAssigned = true;
    }
    return { ...bucket, isPeak };
  });
  const peakMonth = monthlyActivity.find((m) => m.isPeak) ?? null;

  // Finalize weekday stats
  const weekdayActivity: WrappedWeekdayStat[] = WEEKDAYS_ES.map((meta, index) => ({
    index,
    shortLabel: meta.shortLabel,
    label: meta.label,
    count: weekdayCounts[index] ?? 0,
  }));
  const favoriteWeekday =
    totalSubmissions > 0
      ? weekdayActivity.reduce((best, item) => (item.count > best.count ? item : best))
      : null;

  // Finalize time-of-day stats
  const timeOfDay: WrappedTimeSlotStat[] = TIME_SLOTS_META.map((meta) => {
    const count = timeSlotCounts[meta.id];
    const percentage = totalSubmissions > 0 ? Math.round((count / totalSubmissions) * 100) : 0;
    return {
      id: meta.id,
      label: meta.label,
      rangeLabel: meta.rangeLabel,
      count,
      percentage,
    };
  });
  const dominantTimeOfDay =
    totalSubmissions > 0
      ? timeOfDay.reduce((best, item) => (item.count > best.count ? item : best))
      : null;

  const averageBase20 = gradedCount > 0 ? gradedBase20Sum / gradedCount : null;
  const onTimeRate =
    totalSubmissions > 0 ? Math.round((onTimeCount / totalSubmissions) * 100) : null;
  const longestActiveWeekStreak = computeLongestWeekStreak(submissionTimestamps);
  const activeMonthsCount = monthlyActivity.filter((m) => m.submissions > 0).length;

  const archetype = determineArchetype({
    totalSubmissions,
    averageBase20,
    gradedCount,
    onTimeRate,
    nightAndDawnRatio: totalSubmissions > 0 ? nightAndDawnSubmissions / totalSubmissions : 0,
    clutchRatio: totalSubmissions > 0 ? clutchSubmissions / totalSubmissions : 0,
    earlyBirdRatio: totalSubmissions > 0 ? earlyBirdSubmissions / totalSubmissions : 0,
    activeMonthsCount,
    longestActiveWeekStreak,
  });

  const hasActivity =
    topCoursesAll.length > 0 ||
    totalSubmissions > 0 ||
    gradedCount > 0 ||
    announcementsCount > 0 ||
    conversationsCount > 0;

  return {
    generatedAt: now.toISOString(),
    windowStartIso: windowStartDate.toISOString(),
    windowEndIso: windowEndDate.toISOString(),
    periodLabel,
    yearLabel,
    studentName,
    studentShortName,
    coursesCount: topCoursesAll.length,
    terms: Array.from(termSet).sort(),
    totalAssignmentsInYear,
    totalSubmissions,
    totalQuizzesCompleted,
    onTimeCount,
    lateCount,
    onTimeRate,
    gradedCount,
    averageBase20,
    highGradesCount,
    perfectScoresCount,
    beatClassMeanCount,
    beatClassMeanTotal,
    bestEvaluation,
    topCourses: topCoursesAll.slice(0, 5),
    monthlyActivity,
    peakMonth,
    weekdayActivity,
    favoriteWeekday,
    timeOfDay,
    dominantTimeOfDay,
    longestActiveWeekStreak,
    closestToDeadline,
    earliestSubmission,
    announcementsCount,
    conversationsCount,
    messagesExchangedCount,
    archetype,
    hasActivity,
  };
}
