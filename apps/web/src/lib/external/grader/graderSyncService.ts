import {
  normalizeCoursesShard,
  normalizeGradesShard,
  planGraderCoursesSync,
  planGraderEvaluationsSync,
  type CanvasCourse,
  type CustomCalendarEvent,
  type GraderCoursesShardData,
  type GraderExternalChangesFile,
  type GraderGradesShardData,
  type SkippedOverWeightEvaluation,
} from "@modulo7/shared";
import { googleSession } from "../../auth/googleSession.ts";
import { getStoredFavoriteCourses } from "../../sync/db.ts";
import { localCalendarRepository } from "../../sync/localCalendarRepository.ts";
import { readGraderJsonFile, writeGraderJsonFile } from "./graderDriveClient.ts";
import {
  getReadyGraderIntegrations,
  updateGraderSyncConfig,
  type GraderVariant,
} from "./graderService.ts";

export interface GraderVariantSyncError {
  integrationId: string;
  label: string;
  variant?: GraderVariant;
  message: string;
}

export interface GraderCoursesSyncSummary {
  integrationsSynced: string[];
  variantsSynced: GraderVariant[];
  createdCount: number;
  skippedCount: number;
  errors: GraderVariantSyncError[];
}

export interface GraderEvaluationsSyncSummary {
  integrationsSynced: string[];
  variantsSynced: GraderVariant[];
  coursesCreatedCount: number;
  createdCount: number;
  skippedExistingCount: number;
  ignoredWithoutWeightCount: number;
  skippedOverWeightLimit: SkippedOverWeightEvaluation[];
  errors: GraderVariantSyncError[];
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return "Error desconocido al sincronizar con Grader.";
}

export async function syncCurrentCoursesToGrader(
  currentCourses?: readonly CanvasCourse[],
): Promise<GraderCoursesSyncSummary> {
  const readyIntegrations = getReadyGraderIntegrations();
  const summary: GraderCoursesSyncSummary = {
    integrationsSynced: [],
    variantsSynced: [],
    createdCount: 0,
    skippedCount: 0,
    errors: [],
  };

  if (readyIntegrations.length === 0 || !googleSession.getStored()) {
    return summary;
  }

  const courses = currentCourses ?? (await getStoredFavoriteCourses());
  const nowMillis = Date.now();

  for (const integration of readyIntegrations) {
    try {
      const [coursesShard, externalChanges] = await Promise.all([
        readGraderJsonFile<GraderCoursesShardData>(integration.files.courses.fileId),
        readGraderJsonFile<GraderExternalChangesFile>(integration.files.externalChanges.fileId),
      ]);

      const plan = planGraderCoursesSync({
        currentCourses: courses,
        existingGraderCourses: normalizeCoursesShard(coursesShard),
        pendingExternalChanges: externalChanges,
        nowMillis,
      });

      if (plan.coursesToCreate.length > 0) {
        await writeGraderJsonFile(
          integration.files.externalChanges.fileId,
          plan.nextExternalChanges,
        );
      }

      summary.integrationsSynced.push(integration.id);
      if (integration.variant) {
        summary.variantsSynced.push(integration.variant);
      }
      summary.createdCount += plan.coursesToCreate.length;
      summary.skippedCount += plan.skippedCount;
    } catch (error) {
      summary.errors.push({
        integrationId: integration.id,
        label: integration.label,
        ...(integration.variant ? { variant: integration.variant } : {}),
        message: `${integration.label}: ${getErrorMessage(error)}`,
      });
    }
  }

  if (summary.integrationsSynced.length > 0) {
    updateGraderSyncConfig({ lastCoursesSyncAt: new Date(nowMillis).toISOString() });
  }

  return summary;
}

export interface SyncEvaluationsToGraderOptions {
  events?: readonly CustomCalendarEvent[];
  currentCourses?: readonly CanvasCourse[];
}

let inFlightFullEvaluationsSync: Promise<GraderEvaluationsSyncSummary> | null = null;
let evaluationsSyncTail: Promise<unknown> = Promise.resolve();

export function syncEvaluationsToGrader(
  options: SyncEvaluationsToGraderOptions = {},
): Promise<GraderEvaluationsSyncSummary> {
  const isFullSync = !options.events && !options.currentCourses;
  if (isFullSync && inFlightFullEvaluationsSync) {
    return inFlightFullEvaluationsSync;
  }

  const runPromise = evaluationsSyncTail.then(
    () => executeSyncEvaluationsToGrader(options),
    () => executeSyncEvaluationsToGrader(options),
  );
  evaluationsSyncTail = runPromise.catch(() => undefined);

  if (isFullSync) {
    inFlightFullEvaluationsSync = runPromise.finally(() => {
      if (inFlightFullEvaluationsSync === runPromise) {
        inFlightFullEvaluationsSync = null;
      }
    });
    return inFlightFullEvaluationsSync;
  }

  return runPromise;
}

async function executeSyncEvaluationsToGrader(
  options: SyncEvaluationsToGraderOptions = {},
): Promise<GraderEvaluationsSyncSummary> {
  const readyIntegrations = getReadyGraderIntegrations();
  const summary: GraderEvaluationsSyncSummary = {
    integrationsSynced: [],
    variantsSynced: [],
    coursesCreatedCount: 0,
    createdCount: 0,
    skippedExistingCount: 0,
    ignoredWithoutWeightCount: 0,
    skippedOverWeightLimit: [],
    errors: [],
  };

  if (readyIntegrations.length === 0 || !googleSession.getStored()) {
    return summary;
  }

  const [courses, events] = await Promise.all([
    options.currentCourses ? Promise.resolve(options.currentCourses) : getStoredFavoriteCourses(),
    options.events
      ? Promise.resolve(options.events)
      : localCalendarRepository.getSnapshot().then((snapshot) => snapshot.customEvents),
  ]);
  const nowMillis = Date.now();
  const seenOverWeightIds = new Set<string>();

  for (const integration of readyIntegrations) {
    try {
      const [coursesShard, gradesShard, externalChanges] = await Promise.all([
        readGraderJsonFile<GraderCoursesShardData>(integration.files.courses.fileId),
        readGraderJsonFile<GraderGradesShardData>(integration.files.grades.fileId),
        readGraderJsonFile<GraderExternalChangesFile>(integration.files.externalChanges.fileId),
      ]);

      const plan = planGraderEvaluationsSync({
        events,
        currentCourses: courses,
        existingGraderCourses: normalizeCoursesShard(coursesShard),
        existingGraderGrades: normalizeGradesShard(gradesShard),
        pendingExternalChanges: externalChanges,
        nowMillis,
      });

      const hasWrites =
        plan.coursesToCreate.length > 0 || plan.evaluationsToCreate.length > 0;

      if (hasWrites) {
        await writeGraderJsonFile(
          integration.files.externalChanges.fileId,
          plan.nextExternalChanges,
        );
      }

      summary.integrationsSynced.push(integration.id);
      if (integration.variant) {
        summary.variantsSynced.push(integration.variant);
      }
      summary.coursesCreatedCount += plan.coursesToCreate.length;
      summary.createdCount += plan.evaluationsToCreate.length;
      summary.skippedExistingCount += plan.skippedExistingCount;
      summary.ignoredWithoutWeightCount += plan.ignoredWithoutWeightCount;

      for (const skipped of plan.skippedOverWeightLimit) {
        if (!seenOverWeightIds.has(skipped.eventId)) {
          seenOverWeightIds.add(skipped.eventId);
          summary.skippedOverWeightLimit.push(skipped);
        }
      }
    } catch (error) {
      summary.errors.push({
        integrationId: integration.id,
        label: integration.label,
        ...(integration.variant ? { variant: integration.variant } : {}),
        message: `${integration.label}: ${getErrorMessage(error)}`,
      });
    }
  }

  if (summary.integrationsSynced.length > 0) {
    updateGraderSyncConfig({ lastEvaluationsSyncAt: new Date(nowMillis).toISOString() });
  }

  return summary;
}
