import {
  normalizeCoursesShard,
  normalizeGradesShard,
  planGraderCoursesSync,
  planGraderEvaluationsPull,
  planGraderEvaluationsSync,
  type CanvasCourse,
  type CustomCalendarEvent,
  type GraderBackupCourse,
  type GraderBackupGrade,
  type GraderCoursesShardData,
  type GraderExternalChangesFile,
  type GraderGradesShardData,
  type SkippedOverWeightEvaluation,
} from "@modulo7/shared";
import { getStoredPat } from "../../auth/canvasSession.ts";
import { googleSession } from "../../auth/googleSession.ts";
import { saveCustomCalendarEvents } from "../../sync/calendarSyncService.ts";
import { getStoredFavoriteCourses } from "../../sync/db.ts";
import { localCalendarRepository } from "../../sync/localCalendarRepository.ts";
import { getStoredPushPreferences } from "../../ui/preferences/preferencesStore.ts";
import { readGraderJsonFile, writeGraderJsonFile } from "./graderDriveClient.ts";
import {
  getReadyGraderIntegrations,
  updateGraderSyncConfig,
  type GraderVariant,
  type ReadyGraderIntegration,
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
  updatedCount: number;
  pulledCount: number;
  skippedUnchangedCount: number;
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

interface IntegrationEvaluationSnapshot {
  integration: ReadyGraderIntegration;
  courses: GraderBackupCourse[];
  grades: GraderBackupGrade[];
  externalChanges: GraderExternalChangesFile | null;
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
    updatedCount: 0,
    pulledCount: 0,
    skippedUnchangedCount: 0,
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

  // Phase 1: Read all ready integrations so pull can resolve LWW across them before pushing.
  const snapshots: IntegrationEvaluationSnapshot[] = [];
  for (const integration of readyIntegrations) {
    try {
      const [coursesShard, gradesShard, externalChanges] = await Promise.all([
        readGraderJsonFile<GraderCoursesShardData>(integration.files.courses.fileId),
        readGraderJsonFile<GraderGradesShardData>(integration.files.grades.fileId),
        readGraderJsonFile<GraderExternalChangesFile>(integration.files.externalChanges.fileId),
      ]);
      snapshots.push({
        integration,
        courses: normalizeCoursesShard(coursesShard),
        grades: normalizeGradesShard(gradesShard),
        externalChanges,
      });
    } catch (error) {
      summary.errors.push({
        integrationId: integration.id,
        label: integration.label,
        ...(integration.variant ? { variant: integration.variant } : {}),
        message: `${integration.label}: ${getErrorMessage(error)}`,
      });
    }
  }

  // Phase 2: Pull newer edits from Grader into M7.5 (only for m7_eval_* active events).
  const mergedEventsById = new Map<string, CustomCalendarEvent>(
    events.map((event) => [event.id, event]),
  );
  const pulledById = new Map<string, CustomCalendarEvent>();

  for (const snapshot of snapshots) {
    const pullResult = planGraderEvaluationsPull({
      events: Array.from(mergedEventsById.values()),
      existingGraderGrades: snapshot.grades,
      pendingExternalChanges: snapshot.externalChanges,
    });
    for (const pulledEvent of pullResult.evaluationsToPull) {
      mergedEventsById.set(pulledEvent.id, pulledEvent);
      pulledById.set(pulledEvent.id, pulledEvent);
    }
  }

  if (pulledById.size > 0) {
    await saveCustomCalendarEvents({
      events: Array.from(pulledById.values()),
      token: getStoredPat() ?? "",
      shouldSyncWithServer: getStoredPushPreferences().calendarFeedEnabled,
    });
    summary.pulledCount = pulledById.size;
  }

  // Phase 3: Push M7.5 state (including pulled winners) back to each integration.
  const finalEvents = Array.from(mergedEventsById.values());
  for (const snapshot of snapshots) {
    const { integration } = snapshot;
    try {
      const plan = planGraderEvaluationsSync({
        events: finalEvents,
        currentCourses: courses,
        existingGraderCourses: snapshot.courses,
        existingGraderGrades: snapshot.grades,
        pendingExternalChanges: snapshot.externalChanges,
        nowMillis,
      });

      const hasWrites =
        plan.coursesToCreate.length > 0 ||
        plan.evaluationsToCreate.length > 0 ||
        plan.evaluationsToUpdate.length > 0;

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
      summary.updatedCount += plan.evaluationsToUpdate.length;
      summary.skippedUnchangedCount += plan.skippedUnchangedCount;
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
