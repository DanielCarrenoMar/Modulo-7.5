import {
  formatUtcMinus4DateInput,
  getUtcMinus4DateParts,
  isActiveCustomEvent,
  normalizeDateOnlyToUtcMinus4,
  resolveScheduleTimeForCourseDate,
  type AiProviderConfig,
  type CanvasCourse,
  type CustomCalendarEvent,
  type EvaluationCandidate,
  type ExtractedEvaluation,
  type ScheduleBlock,
} from "@modulo7/shared";
import { getStoredPat } from "../../../lib/auth/canvasSession.ts";
import {
  applyCustomCalendarEventEdits,
  softDeleteCustomCalendarEvents,
  type CustomCalendarEventDraft,
} from "../../../lib/sync/calendarEventEditor.ts";
import { localCalendarRepository } from "../../../lib/sync/localCalendarRepository.ts";
import {
  getStoredCourseFrontPage,
  getStoredFileBlob,
  getStoredFilesForCourses,
  getStoredPagesForCourses,
} from "../../../lib/sync/db.ts";
import {
  getStoredPushPreferences,
  getStoredServerSyncEnabled,
} from "../../../lib/ui/preferences/preferencesStore.ts";
import { extractPdfTextFromBlob } from "../readFiles/pdfText.ts";
import { parseDateSignalToKey, rankEvaluationCandidates } from "./candidates.ts";
import { extractEvaluationsWithOptionalAi, NO_FUTURE_EVALUATIONS_ERROR } from "./providers.ts";
import {
  removeCourseEvalAssociation,
  saveCourseEvalAssociation,
  type CourseEvalDocumentAssociation,
} from "./autoExtractStore.ts";

const TEXT_FILE_EXTENSIONS = [".txt", ".md", ".csv", ".json", ".html", ".htm"];

function isTextLikeFile(filename: string, contentType?: string): boolean {
  if (contentType?.toLowerCase().startsWith("text/")) {
    return true;
  }
  const lower = filename.toLowerCase();
  return TEXT_FILE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function isPdfFile(filename: string, contentType?: string): boolean {
  if (contentType?.toLowerCase().includes("pdf")) {
    return true;
  }
  return filename.toLowerCase().endsWith(".pdf");
}

function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function formatWeightForId(weightPercent: number | null | undefined): string {
  if (typeof weightPercent !== "number" || !Number.isFinite(weightPercent)) {
    return "";
  }
  const normalized = Number(weightPercent.toFixed(4)).toString().replace(".", "_");
  return `-w${normalized}`;
}

export function buildExtractedEventId(
  courseId: number,
  fileOrigin: string,
  date: string,
  weightPercent: number | null,
  title: string,
): string {
  const originSlug = slugifyTitle(fileOrigin).slice(0, 24) || "doc";
  const dateKey = getNormalizedDateKey(date);
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    return `${courseId}-${originSlug}-${dateKey}${formatWeightForId(weightPercent)}`;
  }
  const titleSlug = slugifyTitle(title).slice(0, 32) || "eval";
  return `${courseId}-${originSlug}-${titleSlug}`;
}

export interface ExtractedEventIdCandidate {
  title: string;
  date: string;
  weightPercent: number | null;
  fallbackId: string;
}

const WEIGHT_MATCH_EPSILON = 1e-6;

function weightsMatch(
  left: number | null | undefined,
  right: number | null | undefined,
): boolean {
  const leftIsNumber = typeof left === "number" && Number.isFinite(left);
  const rightIsNumber = typeof right === "number" && Number.isFinite(right);
  if (leftIsNumber && rightIsNumber) {
    return Math.abs(left - right) <= WEIGHT_MATCH_EPSILON;
  }
  return !leftIsNumber && !rightIsNumber;
}

function getNormalizedDateKey(rawDate: string): string {
  const formatted = formatUtcMinus4DateInput(rawDate);
  if (formatted) {
    return formatted;
  }
  const trimmed = rawDate.trim();
  return /^\d{4}-\d{2}-\d{2}/.test(trimmed) ? trimmed.slice(0, 10) : trimmed;
}

/**
 * Matches newly extracted evaluations against existing active events from the same
 * `(courseId, fileOrigin)` so rescanning or enriching titles/descriptions with AI
 * preserves existing event IDs (keeping Grader `m7_eval_<id>` links intact).
 */
export function resolveReusedExtractedEventIds(
  courseId: number,
  fileOrigin: string | null,
  incoming: readonly ExtractedEventIdCandidate[],
  existingEvents: readonly CustomCalendarEvent[],
): string[] {
  const eligible = existingEvents.filter(
    (event) =>
      isActiveCustomEvent(event) &&
      event.courseId === courseId &&
      (fileOrigin !== null ? event.fileOrigin === fileOrigin : event.fileOrigin == null),
  );

  const assigned: Array<string | null> = incoming.map(() => null);
  const claimedExistingIds = new Set<string>();

  const tryMatchPass = (
    predicate: (candidate: ExtractedEventIdCandidate, existing: CustomCalendarEvent) => boolean,
  ): void => {
    for (let index = 0; index < incoming.length; index += 1) {
      if (assigned[index] !== null) {
        continue;
      }
      const candidate = incoming[index]!;
      const match = eligible.find(
        (existing) => !claimedExistingIds.has(existing.id) && predicate(candidate, existing),
      );
      if (match) {
        assigned[index] = match.id;
        claimedExistingIds.add(match.id);
      }
    }
  };

  // Pass 1: Exact ID match (unchanged title and slot).
  tryMatchPass((candidate, existing) => existing.id === candidate.fallbackId);

  // Pass 2: Same calendar date (UTC-4) and same weight (primary AI enrichment match).
  tryMatchPass(
    (candidate, existing) =>
      getNormalizedDateKey(candidate.date) === getNormalizedDateKey(existing.date) &&
      weightsMatch(candidate.weightPercent, existing.weightPercent),
  );

  // Pass 3: Same calendar date (UTC-4) (handles weight changes on the same date).
  tryMatchPass(
    (candidate, existing) =>
      getNormalizedDateKey(candidate.date) === getNormalizedDateKey(existing.date),
  );

  // Pass 4: Same normalized title and same weight (handles date rescheduling).
  tryMatchPass((candidate, existing) => {
    const candidateSlug = slugifyTitle(candidate.title);
    return (
      candidateSlug.length > 0 &&
      candidateSlug === slugifyTitle(existing.title) &&
      weightsMatch(candidate.weightPercent, existing.weightPercent)
    );
  });

  const usedResultIds = new Set<string>(assigned.filter((id): id is string => id !== null));
  return incoming.map((candidate, index) => {
    const matchedId = assigned[index];
    if (typeof matchedId === "string") {
      return matchedId;
    }
    let nextId = candidate.fallbackId;
    let suffix = 2;
    while (usedResultIds.has(nextId)) {
      nextId = `${candidate.fallbackId}-${suffix}`;
      suffix += 1;
    }
    usedResultIds.add(nextId);
    return nextId;
  });
}

export function buildCandidateFingerprint(candidate: EvaluationCandidate): string {
  const textLen = candidate.textContent?.length ?? 0;
  return `${candidate.id}|${candidate.title}|${textLen}|${candidate.downloaded ? 1 : 0}`;
}

export function hasOnlyPastDetectedDates(
  candidate: EvaluationCandidate,
  referenceDate: Date = new Date(),
): boolean {
  if (candidate.detectedDates.length === 0) {
    return false;
  }
  const todayParts = getUtcMinus4DateParts(referenceDate);
  const todayKey = todayParts.year * 10000 + todayParts.month * 100 + todayParts.day;
  let parsedCount = 0;

  for (const rawDate of candidate.detectedDates) {
    const key = parseDateSignalToKey(rawDate, todayParts.year);
    if (key === null) {
      continue;
    }
    parsedCount += 1;
    if (key >= todayKey) {
      return false;
    }
  }

  return parsedCount > 0;
}

export async function loadCourseEvaluationCandidates(
  course: CanvasCourse,
): Promise<EvaluationCandidate[]> {
  const [frontPage, pages, files] = await Promise.all([
    getStoredCourseFrontPage(course.id),
    getStoredPagesForCourses([course.id]),
    getStoredFilesForCourses([course.id]),
  ]);

  const candidateFiles = [];
  for (const file of files) {
    let textContent: string | undefined;
    let pdfBlob: Blob | undefined;
    if (file.cachedOffline) {
      const isText = isTextLikeFile(file.filename, file["content-type"]);
      const isPdf = isPdfFile(file.filename, file["content-type"]);
      if (isText || isPdf) {
        const storedBlob = await getStoredFileBlob(file.id);
        if (storedBlob?.blob) {
          if (isText) {
            try {
              textContent = await storedBlob.blob.text();
            } catch {
              textContent = undefined;
            }
          } else if (isPdf) {
            pdfBlob = storedBlob.blob;
          }
        }
      }
    }
    candidateFiles.push({
      id: `file-${file.id}`,
      filename: file.filename,
      displayName: file.display_name,
      contentType: file["content-type"],
      downloaded: file.cachedOffline,
      ...(pdfBlob ? { blob: pdfBlob } : {}),
      ...(textContent ? { textContent } : {}),
    });
  }

  return rankEvaluationCandidates({
    courseId: course.id,
    frontPageHtml: frontPage.found ? frontPage.page?.body : null,
    frontPageTitle: frontPage.found ? frontPage.page?.title : null,
    publicDescription: course.public_description,
    pages: pages.map((page) => ({
      id: `page-${page.url}`,
      title: page.title,
      html: page.body ?? "",
    })),
    files: candidateFiles,
    extractPdfText: (blob) => extractPdfTextFromBlob(blob),
  });
}

export interface PersistCourseExtractedEventsInput {
  course: CanvasCourse;
  fileOrigin: string;
  evaluations: readonly ExtractedEvaluation[];
  scheduleBlocks: readonly ScheduleBlock[];
  courseColorById: Readonly<Record<number, string>>;
  removePreviousOrigin?: string | null;
}

export async function persistCourseExtractedEvents({
  course,
  fileOrigin,
  evaluations,
  scheduleBlocks,
  courseColorById,
  removePreviousOrigin,
}: PersistCourseExtractedEventsInput): Promise<CustomCalendarEvent[]> {
  const snapshot = await localCalendarRepository.getSnapshot();

  const originsToSoftDelete = new Set<string>([fileOrigin]);
  if (removePreviousOrigin && removePreviousOrigin.trim().length > 0) {
    originsToSoftDelete.add(removePreviousOrigin.trim());
  }

  const preparedEvents = evaluations
    .filter((item) => item.title.trim().length > 0 && item.date.trim().length > 0)
    .map((item) => {
      const trimmedDate = item.date.trim();
      let resolvedDate = normalizeDateOnlyToUtcMinus4(trimmedDate);
      if (/^\d{4}-\d{2}-\d{2}$/.test(trimmedDate) && scheduleBlocks.length > 0) {
        const { exactDayStartTime } = resolveScheduleTimeForCourseDate(
          course,
          trimmedDate,
          scheduleBlocks,
        );
        if (exactDayStartTime) {
          resolvedDate = `${trimmedDate}T${exactDayStartTime}:00-04:00`;
        }
      }
      const trimmedTitle = item.title.trim();
      return {
        fallbackId: buildExtractedEventId(
          course.id,
          fileOrigin,
          resolvedDate,
          item.weightPercent,
          trimmedTitle,
        ),
        title: trimmedTitle,
        date: resolvedDate,
        weightPercent: item.weightPercent,
        ...(item.notes && item.notes.trim().length > 0 ? { description: item.notes.trim() } : {}),
      };
    });

  const resolvedIds = resolveReusedExtractedEventIds(
    course.id,
    fileOrigin,
    preparedEvents,
    snapshot.customEvents,
  );

  const nextEvents: CustomCalendarEventDraft[] = preparedEvents.map((item, index) => ({
    id: resolvedIds[index]!,
    courseId: course.id,
    courseName: course.name,
    title: item.title,
    date: item.date,
    weightPercent: item.weightPercent,
    ...(item.description ? { description: item.description } : {}),
    fileOrigin,
  }));

  const nextEventIds = new Set(nextEvents.map((event) => event.id));
  const tombstones: CustomCalendarEvent[] = snapshot.customEvents.filter(
    (event) =>
      isActiveCustomEvent(event) &&
      event.courseId === course.id &&
      typeof event.fileOrigin === "string" &&
      originsToSoftDelete.has(event.fileOrigin) &&
      !nextEventIds.has(event.id),
  );

  if (nextEvents.length === 0 && tombstones.length === 0) {
    return [];
  }

  const preferences = getStoredPushPreferences();
  const shouldSyncWithServer = preferences.calendarFeedEnabled || getStoredServerSyncEnabled();
  const pat = getStoredPat();
  const { savedEvents } = await applyCustomCalendarEventEdits({
    events: nextEvents,
    tombstones,
    existingEvents: snapshot.customEvents,
    token: pat ?? "",
    courseColors: courseColorById,
    shouldSyncWithServer,
    currentCourses: [course],
  });

  return savedEvents;
}

export async function removeExtractedEventsForCourseOrigin(
  courseId: number,
  fileOrigin: string,
  courseColorById: Readonly<Record<number, string>>,
): Promise<number> {
  const snapshot = await localCalendarRepository.getSnapshot();
  const tombstones: CustomCalendarEvent[] = snapshot.customEvents.filter(
    (event) =>
      isActiveCustomEvent(event) &&
      event.courseId === courseId &&
      event.fileOrigin === fileOrigin,
  );

  if (tombstones.length > 0) {
    const preferences = getStoredPushPreferences();
    const shouldSyncWithServer = preferences.calendarFeedEnabled || getStoredServerSyncEnabled();
    const pat = getStoredPat();
    await softDeleteCustomCalendarEvents(tombstones, {
      existingEvents: snapshot.customEvents,
      token: pat ?? "",
      courseColors: courseColorById,
      shouldSyncWithServer,
    });
  }

  return tombstones.length;
}

export async function countActiveEventsForCourseOrigin(
  courseId: number,
  fileOrigin: string,
): Promise<number> {
  const snapshot = await localCalendarRepository.getSnapshot();
  return snapshot.customEvents.filter(
    (event) =>
      isActiveCustomEvent(event) && event.courseId === courseId && event.fileOrigin === fileOrigin,
  ).length;
}

export interface ScanAndSaveCourseDocumentInput {
  course: CanvasCourse;
  candidate: EvaluationCandidate;
  providerConfig: AiProviderConfig | null;
  scheduleBlocks: readonly ScheduleBlock[];
  courseColorById: Readonly<Record<number, string>>;
  removePreviousOrigin?: string | null;
  enrichTitleAndDescription?: boolean;
  referenceDate?: Date;
}

export type ScanAndSaveCourseDocumentResult =
  | {
      ok: true;
      association: CourseEvalDocumentAssociation;
      savedCount: number;
      keptExistingPastEvents?: boolean;
    }
  | {
      ok: false;
      error: string;
      reason?: "no_future_evaluations";
    };

export async function scanAndSaveCourseDocument({
  course,
  candidate,
  providerConfig,
  scheduleBlocks,
  courseColorById,
  removePreviousOrigin,
  enrichTitleAndDescription,
  referenceDate,
}: ScanAndSaveCourseDocumentInput): Promise<ScanAndSaveCourseDocumentResult> {
  const result = await extractEvaluationsWithOptionalAi(
    providerConfig,
    [
      {
        id: candidate.id,
        title: candidate.title,
        content: candidate.textContent ?? "",
      },
    ],
    {
      courseName: course.name,
      ...(enrichTitleAndDescription ? { enrichTitleAndDescription: true } : {}),
      ...(referenceDate ? { referenceDate } : {}),
    },
  );

  const isNoFutureEvaluations =
    (!result.ok && result.error === NO_FUTURE_EVALUATIONS_ERROR) ||
    (result.ok && result.evaluations.length === 0 && candidate.detectedDates.length > 0) ||
    (!result.ok && hasOnlyPastDetectedDates(candidate, referenceDate));

  if (isNoFutureEvaluations) {
    const existingActiveCount = await countActiveEventsForCourseOrigin(course.id, candidate.id);
    if (existingActiveCount > 0) {
      if (removePreviousOrigin && removePreviousOrigin !== candidate.id) {
        await removeExtractedEventsForCourseOrigin(
          course.id,
          removePreviousOrigin,
          courseColorById,
        );
      }
      const association: CourseEvalDocumentAssociation = {
        courseId: course.id,
        fileOrigin: candidate.id,
        documentTitle: candidate.title,
        sourceFingerprint: buildCandidateFingerprint(candidate),
        lastScannedAt: Reflect.construct(Date, []).toISOString(),
        extractedCount: existingActiveCount,
      };
      saveCourseEvalAssociation(association);
      return {
        ok: true,
        association,
        savedCount: existingActiveCount,
        keptExistingPastEvents: true,
      };
    }

    if (removePreviousOrigin) {
      await removeExtractedEventsForCourseOrigin(course.id, removePreviousOrigin, courseColorById);
    }
    removeCourseEvalAssociation(course.id);
    return {
      ok: false,
      reason: "no_future_evaluations",
      error: "Sin evaluaciones posteriores a hoy",
    };
  }

  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  const savedEvents = await persistCourseExtractedEvents({
    course,
    fileOrigin: candidate.id,
    evaluations: result.evaluations,
    scheduleBlocks,
    courseColorById,
    removePreviousOrigin,
  });

  const association: CourseEvalDocumentAssociation = {
    courseId: course.id,
    fileOrigin: candidate.id,
    documentTitle: candidate.title,
    sourceFingerprint: buildCandidateFingerprint(candidate),
    lastScannedAt: Reflect.construct(Date, []).toISOString(),
    extractedCount: savedEvents.length,
  };
  saveCourseEvalAssociation(association);

  return { ok: true, association, savedCount: savedEvents.length };
}
