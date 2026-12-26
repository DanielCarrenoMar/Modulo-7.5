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
import { getStoredFavoriteCourses } from "./db.ts";
import {
  discoverGraderDriveFiles,
  readGraderJsonFile,
  writeGraderJsonFile,
} from "./graderDriveClient.ts";
import {
  getLinkedGraderFiles,
  getReadyGraderVariants,
  GRADER_TARGETS,
  isGraderVariantReady,
  replaceAllLinkedGraderFiles,
  updateGraderSyncConfig,
  type GraderVariant,
  type LinkedGraderFilesMap,
} from "./graderService.ts";
import { localCalendarRepository } from "./localCalendarRepository.ts";

export interface GraderVariantSyncError {
  variant: GraderVariant;
  message: string;
}

export interface GraderCoursesSyncSummary {
  variantsSynced: GraderVariant[];
  createdCount: number;
  skippedCount: number;
  errors: GraderVariantSyncError[];
}

export interface GraderEvaluationsSyncSummary {
  variantsSynced: GraderVariant[];
  coursesCreatedCount: number;
  createdCount: number;
  updatedCount: number;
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

async function resolveReadyGraderFiles(): Promise<{
  linkedMap: LinkedGraderFilesMap;
  readyVariants: GraderVariant[];
}> {
  const cachedMap = getLinkedGraderFiles();
  const cachedVariants = getReadyGraderVariants(cachedMap);
  if (cachedVariants.length > 0) {
    return { linkedMap: cachedMap, readyVariants: cachedVariants };
  }

  const discovered = await discoverGraderDriveFiles();
  if (discovered.readyVariants.length > 0) {
    replaceAllLinkedGraderFiles(discovered.linkedFiles);
  }
  return {
    linkedMap: discovered.linkedFiles,
    readyVariants: discovered.readyVariants,
  };
}

export async function syncCurrentCoursesToGrader(
  currentCourses?: readonly CanvasCourse[],
): Promise<GraderCoursesSyncSummary> {
  const { linkedMap, readyVariants } = await resolveReadyGraderFiles();
  const summary: GraderCoursesSyncSummary = {
    variantsSynced: [],
    createdCount: 0,
    skippedCount: 0,
    errors: [],
  };

  if (readyVariants.length === 0) {
    return summary;
  }

  const courses = currentCourses ?? (await getStoredFavoriteCourses());
  const nowMillis = Date.now();

  for (const variant of readyVariants) {
    const variantFiles = linkedMap[variant];
    if (!isGraderVariantReady(variantFiles)) {
      continue;
    }

    try {
      const [coursesShard, externalChanges] = await Promise.all([
        readGraderJsonFile<GraderCoursesShardData>(variantFiles.courses.fileId),
        readGraderJsonFile<GraderExternalChangesFile>(variantFiles.externalChanges.fileId),
      ]);

      const plan = planGraderCoursesSync({
        currentCourses: courses,
        existingGraderCourses: normalizeCoursesShard(coursesShard),
        pendingExternalChanges: externalChanges,
        nowMillis,
      });

      if (plan.coursesToCreate.length > 0) {
        await writeGraderJsonFile(variantFiles.externalChanges.fileId, plan.nextExternalChanges);
      }

      summary.variantsSynced.push(variant);
      summary.createdCount += plan.coursesToCreate.length;
      summary.skippedCount += plan.skippedCount;
    } catch (error) {
      summary.errors.push({
        variant,
        message: `${GRADER_TARGETS[variant].label}: ${getErrorMessage(error)}`,
      });
    }
  }

  if (summary.variantsSynced.length > 0) {
    updateGraderSyncConfig({ lastCoursesSyncAt: new Date(nowMillis).toISOString() });
  }

  return summary;
}

export interface SyncEvaluationsToGraderOptions {
  events?: readonly CustomCalendarEvent[];
  currentCourses?: readonly CanvasCourse[];
}

export async function syncEvaluationsToGrader(
  options: SyncEvaluationsToGraderOptions = {},
): Promise<GraderEvaluationsSyncSummary> {
  const { linkedMap, readyVariants } = await resolveReadyGraderFiles();
  const summary: GraderEvaluationsSyncSummary = {
    variantsSynced: [],
    coursesCreatedCount: 0,
    createdCount: 0,
    updatedCount: 0,
    skippedUnchangedCount: 0,
    ignoredWithoutWeightCount: 0,
    skippedOverWeightLimit: [],
    errors: [],
  };

  if (readyVariants.length === 0) {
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

  for (const variant of readyVariants) {
    const variantFiles = linkedMap[variant];
    if (!isGraderVariantReady(variantFiles)) {
      continue;
    }

    try {
      const [coursesShard, gradesShard, externalChanges] = await Promise.all([
        readGraderJsonFile<GraderCoursesShardData>(variantFiles.courses.fileId),
        readGraderJsonFile<GraderGradesShardData>(variantFiles.grades.fileId),
        readGraderJsonFile<GraderExternalChangesFile>(variantFiles.externalChanges.fileId),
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
        plan.coursesToCreate.length > 0 ||
        plan.evaluationsToCreate.length > 0 ||
        plan.evaluationsToUpdate.length > 0;

      if (hasWrites) {
        await writeGraderJsonFile(variantFiles.externalChanges.fileId, plan.nextExternalChanges);
      }

      summary.variantsSynced.push(variant);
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
        variant,
        message: `${GRADER_TARGETS[variant].label}: ${getErrorMessage(error)}`,
      });
    }
  }

  if (summary.variantsSynced.length > 0) {
    updateGraderSyncConfig({ lastEvaluationsSyncAt: new Date(nowMillis).toISOString() });
  }

  return summary;
}
