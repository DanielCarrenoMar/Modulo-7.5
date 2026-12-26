import {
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
import { localCalendarRepository } from "../../../lib/sync/localCalendarRepository.ts";
import { saveCustomCalendarEvents } from "../../../lib/sync/calendarSyncService.ts";
import { getGraderSyncConfig } from "../../../lib/external/grader/graderService.ts";
import { syncEvaluationsToGrader } from "../../../lib/external/grader/graderSyncService.ts";
import {
  getStoredCourseFrontPage,
  getStoredFileBlob,
  getStoredFilesForCourses,
  getStoredPagesForCourses,
} from "../../../lib/sync/db.ts";
import { getStoredPushPreferences } from "../../../lib/ui/preferences/preferencesStore.ts";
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

function buildExtractedEventId(
  courseId: number,
  fileOrigin: string,
  index: number,
  title: string,
): string {
  const originSlug = slugifyTitle(fileOrigin).slice(0, 24) || "doc";
  const titleSlug = slugifyTitle(title).slice(0, 32) || "eval";
  return `${courseId}-${originSlug}-${index + 1}-${titleSlug}`;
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
  const nowIso = Reflect.construct(Date, []).toISOString();
  const snapshot = await localCalendarRepository.getSnapshot();

  const originsToSoftDelete = new Set<string>([fileOrigin]);
  if (removePreviousOrigin && removePreviousOrigin.trim().length > 0) {
    originsToSoftDelete.add(removePreviousOrigin.trim());
  }

  const nextEvents: CustomCalendarEvent[] = evaluations
    .filter((item) => item.title.trim().length > 0 && item.date.trim().length > 0)
    .map((item, index) => {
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
      return {
        id: buildExtractedEventId(course.id, fileOrigin, index, item.title),
        courseId: course.id,
        courseName: course.name,
        title: item.title.trim(),
        date: resolvedDate,
        weightPercent: item.weightPercent,
        ...(item.notes && item.notes.trim().length > 0 ? { description: item.notes.trim() } : {}),
        fileOrigin,
        updatedAt: nowIso,
        deletedAt: null,
      };
    });

  const nextEventIds = new Set(nextEvents.map((event) => event.id));
  const tombstones: CustomCalendarEvent[] = snapshot.customEvents
    .filter(
      (event) =>
        isActiveCustomEvent(event) &&
        event.courseId === course.id &&
        typeof event.fileOrigin === "string" &&
        originsToSoftDelete.has(event.fileOrigin) &&
        !nextEventIds.has(event.id),
    )
    .map((event) => ({
      ...event,
      updatedAt: nowIso,
      deletedAt: nowIso,
    }));

  const combinedPayload = [...tombstones, ...nextEvents];
  if (combinedPayload.length > 0) {
    const preferences = getStoredPushPreferences();
    const pat = getStoredPat();
    await saveCustomCalendarEvents({
      events: combinedPayload,
      token: pat ?? "",
      courseColors: courseColorById,
      shouldSyncWithServer: preferences.calendarFeedEnabled,
    });
  }

  if (nextEvents.length > 0 && getGraderSyncConfig().syncEvaluationsEnabled) {
    void syncEvaluationsToGrader({
      events: nextEvents,
      currentCourses: [course],
    }).catch(() => {
      // Best-effort background sync to Grader.
    });
  }

  return nextEvents;
}

export async function removeExtractedEventsForCourseOrigin(
  courseId: number,
  fileOrigin: string,
  courseColorById: Readonly<Record<number, string>>,
): Promise<number> {
  const nowIso = Reflect.construct(Date, []).toISOString();
  const snapshot = await localCalendarRepository.getSnapshot();
  const tombstones: CustomCalendarEvent[] = snapshot.customEvents
    .filter(
      (event) =>
        isActiveCustomEvent(event) &&
        event.courseId === courseId &&
        event.fileOrigin === fileOrigin,
    )
    .map((event) => ({
      ...event,
      updatedAt: nowIso,
      deletedAt: nowIso,
    }));

  if (tombstones.length > 0) {
    const preferences = getStoredPushPreferences();
    const pat = getStoredPat();
    await saveCustomCalendarEvents({
      events: tombstones,
      token: pat ?? "",
      courseColors: courseColorById,
      shouldSyncWithServer: preferences.calendarFeedEnabled,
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
