import { getCustomEventTimestampMs, isActiveCustomEvent } from "./calendar.ts";
import type { CanvasCourse } from "./types/canvas.ts";
import type { CustomCalendarEvent } from "./types/domain.ts";

export const GRADER_SCHEMA_VERSION = 1;
export const GRADER_SOURCE_APP = "modulo7";
export const GRADER_COURSE_SYNC_ID_PREFIX = "m7_course_";
export const GRADER_EVALUATION_SYNC_ID_PREFIX = "m7_eval_";
export const GRADER_MAX_COURSE_WEIGHT_PERCENT = 100;
export const GRADER_WEIGHT_EPSILON = 1e-6;

export const GRADER_DEFAULT_EXTERNAL_CHANGES_DESCRIPTION =
  "Append operations to 'operations' to add, update, or delete semesters, courses, grades, or sub-grades. Grader processes them on next sync.";

export type GraderExternalOperationAction =
  | "ADD_SEMESTER"
  | "UPDATE_SEMESTER"
  | "DELETE_SEMESTER"
  | "ADD_COURSE"
  | "UPDATE_COURSE"
  | "DELETE_COURSE"
  | "ADD_GRADE"
  | "UPDATE_GRADE"
  | "DELETE_GRADE"
  | "ADD_SUB_GRADE"
  | "UPDATE_SUB_GRADE"
  | "DELETE_SUB_GRADE";

export interface GraderExternalChangeOperation {
  opId: string;
  timestampEpochMillis: number;
  sourceApp: string;
  action: GraderExternalOperationAction;
  syncId?: string;
  localId?: number;
  semesterSyncId?: string;
  semesterTitle?: string;
  courseSyncId?: string;
  courseTitle?: string;
  uc?: number;
  typeGradeId?: number;
  typeGradeSyncId?: string;
  gradeSyncId?: string;
  gradeTitle?: string;
  title?: string;
  description?: string;
  gradePercentage?: number | null;
  gradeValue?: number | null;
  weightingPercentage?: number;
}

export interface GraderProcessedExternalOperation {
  opId: string;
  action: GraderExternalOperationAction;
  sourceApp: string;
  status: "APPLIED" | "REJECTED";
  entitySyncId?: string | null;
  processedAtEpochMillis: number;
  error?: string | null;
}

export interface GraderExternalChangesFile {
  schemaVersion: number;
  description: string;
  operations: GraderExternalChangeOperation[];
  processedOperations: GraderProcessedExternalOperation[];
}

export interface GraderBackupCourse {
  id?: number;
  syncId: string;
  semesterId?: number | null;
  semesterSyncId?: string | null;
  typeGradeId?: number;
  typeGradeSyncId?: string;
  title: string;
  uc: number;
  updatedAtEpochMillis?: number;
}

export interface GraderBackupGrade {
  id?: number;
  syncId: string;
  courseId?: number;
  courseSyncId: string;
  title: string;
  description?: string;
  gradePercentage?: number | null;
  weightingPercentage: number;
  createdAtEpochMillis?: number;
  updatedAtEpochMillis?: number;
}

export interface GraderCoursesShardData {
  schemaVersion: number;
  items: GraderBackupCourse[];
}

export interface GraderGradesShardData {
  schemaVersion: number;
  items: GraderBackupGrade[];
}

export function normalizeExternalChangesFile(
  raw: Partial<GraderExternalChangesFile> | null | undefined,
): GraderExternalChangesFile {
  return {
    schemaVersion:
      typeof raw?.schemaVersion === "number" ? raw.schemaVersion : GRADER_SCHEMA_VERSION,
    description:
      typeof raw?.description === "string" && raw.description.length > 0
        ? raw.description
        : GRADER_DEFAULT_EXTERNAL_CHANGES_DESCRIPTION,
    operations: Array.isArray(raw?.operations) ? raw.operations : [],
    processedOperations: Array.isArray(raw?.processedOperations) ? raw.processedOperations : [],
  };
}

export function normalizeCoursesShard(
  raw: Partial<GraderCoursesShardData> | null | undefined,
): GraderBackupCourse[] {
  return Array.isArray(raw?.items) ? raw.items : [];
}

export function normalizeGradesShard(
  raw: Partial<GraderGradesShardData> | null | undefined,
): GraderBackupGrade[] {
  return Array.isArray(raw?.items) ? raw.items : [];
}

export function buildGraderCourseExternalId(canvasCourseId: number): string {
  return `${GRADER_COURSE_SYNC_ID_PREFIX}${canvasCourseId}`;
}

export function buildGraderEvaluationExternalId(eventId: string): string {
  return `${GRADER_EVALUATION_SYNC_ID_PREFIX}${eventId}`;
}

export function parseGraderEvaluationEventId(syncId: string | null | undefined): string | null {
  if (typeof syncId !== "string" || !syncId.startsWith(GRADER_EVALUATION_SYNC_ID_PREFIX)) {
    return null;
  }
  const eventId = syncId.slice(GRADER_EVALUATION_SYNC_ID_PREFIX.length);
  return eventId.length > 0 ? eventId : null;
}

export function buildGraderOperationId(prefix: string, entitySyncId: string, nowMillis: number): string {
  return `${GRADER_SOURCE_APP}_${prefix}_${entitySyncId}_${nowMillis}`;
}

export function isValidGraderWeight(weight: unknown): weight is number {
  return (
    typeof weight === "number" &&
    Number.isFinite(weight) &&
    weight > 0 &&
    weight <= GRADER_MAX_COURSE_WEIGHT_PERCENT + GRADER_WEIGHT_EPSILON
  );
}

export function isSyncableGraderEvaluation(event: CustomCalendarEvent): event is CustomCalendarEvent & {
  courseId: number;
  weightPercent: number;
} {
  if (!isActiveCustomEvent(event)) {
    return false;
  }
  if (typeof event.courseId !== "number" || !Number.isFinite(event.courseId)) {
    return false;
  }
  if (event.title.trim().length === 0) {
    return false;
  }
  return isValidGraderWeight(event.weightPercent);
}

function normalizeText(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

function weightsEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= GRADER_WEIGHT_EPSILON;
}

function normalizeEpochMillis(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function collectPendingGradeOperationSyncIds(
  pendingOperations: readonly GraderExternalChangeOperation[],
): Set<string> {
  const pendingIds = new Set<string>();
  for (const op of pendingOperations) {
    if (
      op.action === "ADD_GRADE" ||
      op.action === "UPDATE_GRADE" ||
      op.action === "DELETE_GRADE"
    ) {
      const id = op.syncId ?? op.gradeSyncId;
      if (id) {
        pendingIds.add(id);
      }
    }
  }
  return pendingIds;
}

function collectKnownCourseSyncIds(
  existingCourses: readonly GraderBackupCourse[],
  pendingOperations: readonly GraderExternalChangeOperation[],
): Set<string> {
  const known = new Set<string>();
  for (const course of existingCourses) {
    if (course.syncId) {
      known.add(course.syncId);
    }
  }
  for (const op of pendingOperations) {
    if (op.action === "ADD_COURSE") {
      const id = op.syncId ?? op.courseSyncId;
      if (id) {
        known.add(id);
      }
    }
  }
  return known;
}

export interface PlanGraderCoursesSyncInput {
  currentCourses: readonly CanvasCourse[];
  existingGraderCourses: readonly GraderBackupCourse[];
  pendingExternalChanges: GraderExternalChangesFile | null | undefined;
  nowMillis?: number;
}

export interface PlanGraderCoursesSyncResult {
  coursesToCreate: GraderExternalChangeOperation[];
  skippedCount: number;
  nextExternalChanges: GraderExternalChangesFile;
}

export function planGraderCoursesSync({
  currentCourses,
  existingGraderCourses,
  pendingExternalChanges,
  nowMillis = Date.now(),
}: PlanGraderCoursesSyncInput): PlanGraderCoursesSyncResult {
  const baseFile = normalizeExternalChangesFile(pendingExternalChanges);
  const knownCourseSyncIds = collectKnownCourseSyncIds(existingGraderCourses, baseFile.operations);

  const coursesToCreate: GraderExternalChangeOperation[] = [];
  let skippedCount = 0;

  for (const course of currentCourses) {
    const title = normalizeText(course.name);
    if (!title) {
      skippedCount += 1;
      continue;
    }
    const syncId = buildGraderCourseExternalId(course.id);
    if (knownCourseSyncIds.has(syncId)) {
      skippedCount += 1;
      continue;
    }
    knownCourseSyncIds.add(syncId);
    coursesToCreate.push({
      opId: buildGraderOperationId("course_add", syncId, nowMillis + coursesToCreate.length),
      timestampEpochMillis: nowMillis + coursesToCreate.length,
      sourceApp: GRADER_SOURCE_APP,
      action: "ADD_COURSE",
      syncId,
      title,
      uc: 1,
    });
  }

  return {
    coursesToCreate,
    skippedCount,
    nextExternalChanges: {
      ...baseFile,
      operations: [...baseFile.operations, ...coursesToCreate],
    },
  };
}

interface EffectiveGradeState {
  syncId: string;
  courseSyncId: string;
  title: string;
  description: string;
  weightingPercentage: number;
}

function buildEffectiveGradesMap(
  existingGrades: readonly GraderBackupGrade[],
  pendingOperations: readonly GraderExternalChangeOperation[],
): Map<string, EffectiveGradeState> {
  const bySyncId = new Map<string, EffectiveGradeState>();
  for (const grade of existingGrades) {
    if (!grade.syncId || !grade.courseSyncId || !isValidGraderWeight(grade.weightingPercentage)) {
      continue;
    }
    bySyncId.set(grade.syncId, {
      syncId: grade.syncId,
      courseSyncId: grade.courseSyncId,
      title: normalizeText(grade.title),
      description: normalizeText(grade.description),
      weightingPercentage: grade.weightingPercentage,
    });
  }

  for (const op of pendingOperations) {
    const syncId = op.syncId ?? op.gradeSyncId;
    if (!syncId) {
      continue;
    }
    if (op.action === "ADD_GRADE" && op.courseSyncId && isValidGraderWeight(op.weightingPercentage)) {
      bySyncId.set(syncId, {
        syncId,
        courseSyncId: op.courseSyncId,
        title: normalizeText(op.title ?? op.gradeTitle),
        description: normalizeText(op.description),
        weightingPercentage: op.weightingPercentage,
      });
    } else if (op.action === "UPDATE_GRADE") {
      const current = bySyncId.get(syncId);
      if (!current) {
        continue;
      }
      bySyncId.set(syncId, {
        ...current,
        title: op.title ? normalizeText(op.title) : current.title,
        description: op.description !== undefined ? normalizeText(op.description) : current.description,
        weightingPercentage: isValidGraderWeight(op.weightingPercentage)
          ? op.weightingPercentage
          : current.weightingPercentage,
      });
    } else if (op.action === "DELETE_GRADE") {
      bySyncId.delete(syncId);
    }
  }

  return bySyncId;
}

function computeCourseWeightTotals(
  effectiveGrades: ReadonlyMap<string, EffectiveGradeState>,
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const grade of effectiveGrades.values()) {
    totals.set(grade.courseSyncId, (totals.get(grade.courseSyncId) ?? 0) + grade.weightingPercentage);
  }
  return totals;
}

export interface SkippedOverWeightEvaluation {
  eventId: string;
  title: string;
  courseId: number;
  courseName: string;
  weightPercent: number;
  currentCourseTotal: number;
}

export interface PlanGraderEvaluationsSyncInput {
  events: readonly CustomCalendarEvent[];
  currentCourses: readonly CanvasCourse[];
  existingGraderCourses: readonly GraderBackupCourse[];
  existingGraderGrades: readonly GraderBackupGrade[];
  pendingExternalChanges: GraderExternalChangesFile | null | undefined;
  nowMillis?: number;
}

export interface PlanGraderEvaluationsPullInput {
  events: readonly CustomCalendarEvent[];
  existingGraderGrades: readonly GraderBackupGrade[];
  pendingExternalChanges: GraderExternalChangesFile | null | undefined;
}

export interface PlanGraderEvaluationsPullResult {
  evaluationsToPull: CustomCalendarEvent[];
}

export function planGraderEvaluationsPull({
  events,
  existingGraderGrades,
  pendingExternalChanges,
}: PlanGraderEvaluationsPullInput): PlanGraderEvaluationsPullResult {
  const baseFile = normalizeExternalChangesFile(pendingExternalChanges);
  const pendingGradeSyncIds = collectPendingGradeOperationSyncIds(baseFile.operations);

  const activeEventsById = new Map<string, CustomCalendarEvent>();
  for (const event of events) {
    if (isActiveCustomEvent(event)) {
      activeEventsById.set(event.id, event);
    }
  }

  const pulledByEventId = new Map<string, { event: CustomCalendarEvent; timestampMs: number }>();

  for (const grade of existingGraderGrades) {
    const eventId = parseGraderEvaluationEventId(grade.syncId);
    if (!eventId) {
      continue;
    }
    if (pendingGradeSyncIds.has(grade.syncId)) {
      continue;
    }

    const localEvent = activeEventsById.get(eventId);
    if (!localEvent) {
      continue;
    }

    const graderUpdatedAtMs = normalizeEpochMillis(
      grade.updatedAtEpochMillis ?? grade.createdAtEpochMillis,
    );
    if (graderUpdatedAtMs === null) {
      continue;
    }

    const localUpdatedAtMs = getCustomEventTimestampMs(localEvent);
    if (localUpdatedAtMs !== null && graderUpdatedAtMs <= localUpdatedAtMs) {
      continue;
    }

    const alreadyPulled = pulledByEventId.get(eventId);
    if (alreadyPulled && alreadyPulled.timestampMs >= graderUpdatedAtMs) {
      continue;
    }

    const localTitle = normalizeText(localEvent.title);
    const graderTitle = normalizeText(grade.title);
    const nextTitle = graderTitle.length > 0 ? graderTitle : localTitle;

    const localDescription = normalizeText(localEvent.description);
    const nextDescription = normalizeText(grade.description);

    const nextWeight = isValidGraderWeight(grade.weightingPercentage)
      ? grade.weightingPercentage
      : localEvent.weightPercent;

    const titleChanged = nextTitle !== localTitle;
    const descriptionChanged = nextDescription !== localDescription;
    const weightChanged =
      typeof nextWeight === "number" && typeof localEvent.weightPercent === "number"
        ? !weightsEqual(nextWeight, localEvent.weightPercent)
        : nextWeight !== localEvent.weightPercent;

    if (!titleChanged && !descriptionChanged && !weightChanged) {
      continue;
    }

    const { description: _removedDescription, ...restLocalEvent } = localEvent;
    const pulledEvent: CustomCalendarEvent = {
      ...restLocalEvent,
      title: nextTitle,
      weightPercent: nextWeight,
      ...(nextDescription.length > 0 ? { description: nextDescription } : {}),
      updatedAt: (Reflect.construct(Date, [graderUpdatedAtMs]) as Date).toISOString(),
    };

    pulledByEventId.set(eventId, { event: pulledEvent, timestampMs: graderUpdatedAtMs });
  }

  return {
    evaluationsToPull: Array.from(pulledByEventId.values(), (entry) => entry.event),
  };
}

export interface PlanGraderEvaluationsSyncResult {
  coursesToCreate: GraderExternalChangeOperation[];
  evaluationsToCreate: GraderExternalChangeOperation[];
  evaluationsToUpdate: GraderExternalChangeOperation[];
  evaluationsToPull: CustomCalendarEvent[];
  skippedUnchangedCount: number;
  ignoredWithoutWeightCount: number;
  skippedOverWeightLimit: SkippedOverWeightEvaluation[];
  nextExternalChanges: GraderExternalChangesFile;
}

export function planGraderEvaluationsSync({
  events,
  currentCourses,
  existingGraderCourses,
  existingGraderGrades,
  pendingExternalChanges,
  nowMillis = Date.now(),
}: PlanGraderEvaluationsSyncInput): PlanGraderEvaluationsSyncResult {
  const baseFile = normalizeExternalChangesFile(pendingExternalChanges);
  const { evaluationsToPull } = planGraderEvaluationsPull({
    events,
    existingGraderGrades,
    pendingExternalChanges: baseFile,
  });

  const resolvedEvents =
    evaluationsToPull.length > 0
      ? (() => {
          const pulledById = new Map(evaluationsToPull.map((event) => [event.id, event]));
          return events.map((event) => pulledById.get(event.id) ?? event);
        })()
      : events;

  const knownCourseSyncIds = collectKnownCourseSyncIds(existingGraderCourses, baseFile.operations);
  const effectiveGrades = buildEffectiveGradesMap(existingGraderGrades, baseFile.operations);
  const courseWeightTotals = computeCourseWeightTotals(effectiveGrades);

  const courseNameById = new Map<number, string>();
  for (const course of currentCourses) {
    if (course.name?.trim()) {
      courseNameById.set(course.id, course.name.trim());
    }
  }

  let ignoredWithoutWeightCount = 0;
  const syncableEvents: Array<CustomCalendarEvent & { courseId: number; weightPercent: number }> = [];
  for (const event of resolvedEvents) {
    if (!isActiveCustomEvent(event)) {
      continue;
    }
    if (!isSyncableGraderEvaluation(event)) {
      ignoredWithoutWeightCount += 1;
      continue;
    }
    syncableEvents.push(event);
  }

  // Orden determinista: fecha ascendente y luego ID.
  syncableEvents.sort((a, b) => {
    const dateCompare = a.date.localeCompare(b.date);
    if (dateCompare !== 0) {
      return dateCompare;
    }
    return a.id.localeCompare(b.id);
  });

  const coursesToCreate: GraderExternalChangeOperation[] = [];
  const evaluationsToCreate: GraderExternalChangeOperation[] = [];
  const evaluationsToUpdate: GraderExternalChangeOperation[] = [];
  const skippedOverWeightLimit: SkippedOverWeightEvaluation[] = [];
  let skippedUnchangedCount = 0;
  let opSeq = 0;

  const ensureCourseOperation = (courseId: number, fallbackCourseName?: string): string => {
    const courseSyncId = buildGraderCourseExternalId(courseId);
    if (knownCourseSyncIds.has(courseSyncId)) {
      return courseSyncId;
    }
    knownCourseSyncIds.add(courseSyncId);
    const courseTitle =
      courseNameById.get(courseId) || normalizeText(fallbackCourseName) || `Materia ${courseId}`;
    const ts = nowMillis + opSeq;
    opSeq += 1;
    coursesToCreate.push({
      opId: buildGraderOperationId("course_add", courseSyncId, ts),
      timestampEpochMillis: ts,
      sourceApp: GRADER_SOURCE_APP,
      action: "ADD_COURSE",
      syncId: courseSyncId,
      title: courseTitle,
      uc: 1,
    });
    return courseSyncId;
  };

  for (const event of syncableEvents) {
    const evalSyncId = buildGraderEvaluationExternalId(event.id);
    const courseSyncId = buildGraderCourseExternalId(event.courseId);
    const nextTitle = normalizeText(event.title);
    const nextDescription = normalizeText(event.description);
    const nextWeight = event.weightPercent;
    const resolvedCourseName =
      courseNameById.get(event.courseId) || normalizeText(event.courseName) || `Materia ${event.courseId}`;

    const existing = effectiveGrades.get(evalSyncId);
    if (existing) {
      const titleChanged = existing.title !== nextTitle;
      const descriptionChanged = existing.description !== nextDescription;
      const weightChanged = !weightsEqual(existing.weightingPercentage, nextWeight);

      if (!titleChanged && !descriptionChanged && !weightChanged) {
        skippedUnchangedCount += 1;
        continue;
      }

      const currentCourseTotal = courseWeightTotals.get(existing.courseSyncId) ?? 0;
      const projectedTotal = currentCourseTotal - existing.weightingPercentage + nextWeight;
      const canApplyWeight =
        !weightChanged || projectedTotal <= GRADER_MAX_COURSE_WEIGHT_PERCENT + GRADER_WEIGHT_EPSILON;

      if (weightChanged && !canApplyWeight) {
        skippedOverWeightLimit.push({
          eventId: event.id,
          title: nextTitle,
          courseId: event.courseId,
          courseName: resolvedCourseName,
          weightPercent: nextWeight,
          currentCourseTotal,
        });
      }

      if (!titleChanged && !descriptionChanged && !canApplyWeight) {
        continue;
      }

      ensureCourseOperation(event.courseId, event.courseName);
      const appliedWeight = canApplyWeight ? nextWeight : existing.weightingPercentage;
      const ts = nowMillis + 1000 + opSeq;
      opSeq += 1;

      evaluationsToUpdate.push({
        opId: buildGraderOperationId("grade_update", evalSyncId, ts),
        timestampEpochMillis: ts,
        sourceApp: GRADER_SOURCE_APP,
        action: "UPDATE_GRADE",
        syncId: evalSyncId,
        courseSyncId: existing.courseSyncId,
        title: nextTitle,
        description: nextDescription,
        weightingPercentage: appliedWeight,
      });

      effectiveGrades.set(evalSyncId, {
        ...existing,
        title: nextTitle,
        description: nextDescription,
        weightingPercentage: appliedWeight,
      });
      if (canApplyWeight && weightChanged) {
        courseWeightTotals.set(existing.courseSyncId, projectedTotal);
      }
      continue;
    }

    const currentCourseTotal = courseWeightTotals.get(courseSyncId) ?? 0;
    const projectedTotal = currentCourseTotal + nextWeight;
    if (projectedTotal > GRADER_MAX_COURSE_WEIGHT_PERCENT + GRADER_WEIGHT_EPSILON) {
      skippedOverWeightLimit.push({
        eventId: event.id,
        title: nextTitle,
        courseId: event.courseId,
        courseName: resolvedCourseName,
        weightPercent: nextWeight,
        currentCourseTotal,
      });
      continue;
    }

    ensureCourseOperation(event.courseId, event.courseName);
    const ts = nowMillis + 1000 + opSeq;
    opSeq += 1;

    evaluationsToCreate.push({
      opId: buildGraderOperationId("grade_add", evalSyncId, ts),
      timestampEpochMillis: ts,
      sourceApp: GRADER_SOURCE_APP,
      action: "ADD_GRADE",
      syncId: evalSyncId,
      courseSyncId,
      title: nextTitle,
      description: nextDescription,
      weightingPercentage: nextWeight,
      gradePercentage: null,
    });

    effectiveGrades.set(evalSyncId, {
      syncId: evalSyncId,
      courseSyncId,
      title: nextTitle,
      description: nextDescription,
      weightingPercentage: nextWeight,
    });
    courseWeightTotals.set(courseSyncId, projectedTotal);
  }

  const newOperations = [...coursesToCreate, ...evaluationsToCreate, ...evaluationsToUpdate];

  return {
    coursesToCreate,
    evaluationsToCreate,
    evaluationsToUpdate,
    evaluationsToPull,
    skippedUnchangedCount,
    ignoredWithoutWeightCount,
    skippedOverWeightLimit,
    nextExternalChanges: {
      ...baseFile,
      operations: [...baseFile.operations, ...newOperations],
    },
  };
}
