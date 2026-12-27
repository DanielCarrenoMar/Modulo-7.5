import { describe, expect, it } from "vitest";
import {
  buildGraderCourseExternalId,
  buildGraderEvaluationExternalId,
  isSyncableGraderEvaluation,
  planGraderCoursesSync,
  planGraderEvaluationsSync,
} from "./grader.ts";
import type { CanvasCourse } from "./types/canvas.ts";
import type { CustomCalendarEvent } from "./types/domain.ts";

const makeCourse = (id: number, name: string): CanvasCourse => ({
  id,
  name,
  course_code: `COD-${id}`,
});

const makeEvent = (overrides: Partial<CustomCalendarEvent> = {}): CustomCalendarEvent => ({
  id: "ev-1",
  courseId: 101,
  courseName: "Cálculo II",
  title: "Parcial 1",
  date: "2026-05-10T08:00:00-04:00",
  weightPercent: 25,
  description: "Temas 1 y 2",
  deletedAt: null,
  ...overrides,
});

describe("grader shared sync planners", () => {
  it("deduplicates courses against both courses.json and pending external_changes.json", () => {
    const plan = planGraderCoursesSync({
      currentCourses: [makeCourse(1, "Cálculo I"), makeCourse(2, "Física"), makeCourse(3, "Álgebra")],
      existingGraderCourses: [
        { syncId: buildGraderCourseExternalId(1), title: "Cálculo I", uc: 4 },
      ],
      pendingExternalChanges: {
        schemaVersion: 1,
        description: "desc",
        operations: [
          {
            opId: "pending-1",
            timestampEpochMillis: 100,
            sourceApp: "modulo7",
            action: "ADD_COURSE",
            syncId: buildGraderCourseExternalId(2),
            title: "Física",
            uc: 1,
          },
        ],
        processedOperations: [],
      },
      nowMillis: 1000,
    });

    expect(plan.coursesToCreate).toHaveLength(1);
    expect(plan.coursesToCreate[0]).toMatchObject({
      action: "ADD_COURSE",
      syncId: buildGraderCourseExternalId(3),
      title: "Álgebra",
      sourceApp: "modulo7",
    });
    expect(plan.skippedCount).toBe(2);
    expect(plan.nextExternalChanges.operations).toHaveLength(2);
  });

  it("filters out deleted events and events without valid positive weight", () => {
    expect(isSyncableGraderEvaluation(makeEvent({ weightPercent: 20 }))).toBe(true);
    expect(isSyncableGraderEvaluation(makeEvent({ weightPercent: null }))).toBe(false);
    expect(isSyncableGraderEvaluation(makeEvent({ weightPercent: 0 }))).toBe(false);
    expect(isSyncableGraderEvaluation(makeEvent({ weightPercent: -5 }))).toBe(false);
    expect(isSyncableGraderEvaluation(makeEvent({ weightPercent: 105 }))).toBe(false);
    expect(
      isSyncableGraderEvaluation(makeEvent({ deletedAt: "2026-05-01T00:00:00Z" })),
    ).toBe(false);
  });

  it("auto-creates the M7.5 course in the same batch before adding evaluations", () => {
    const plan = planGraderEvaluationsSync({
      events: [
        makeEvent({ id: "a", weightPercent: 30 }),
        makeEvent({ id: "b", weightPercent: null }),
      ],
      currentCourses: [makeCourse(101, "Cálculo II")],
      existingGraderCourses: [
        { syncId: "manual-course-uuid", title: "Cálculo II", uc: 4 },
      ],
      existingGraderGrades: [],
      pendingExternalChanges: null,
      nowMillis: 2000,
    });

    expect(plan.coursesToCreate).toHaveLength(1);
    expect(plan.coursesToCreate[0]?.syncId).toBe(buildGraderCourseExternalId(101));
    expect(plan.evaluationsToCreate).toHaveLength(1);
    expect(plan.evaluationsToCreate[0]).toMatchObject({
      action: "ADD_GRADE",
      syncId: buildGraderEvaluationExternalId("a"),
      courseSyncId: buildGraderCourseExternalId(101),
      weightingPercentage: 30,
      gradePercentage: null,
    });
    expect(plan.ignoredWithoutWeightCount).toBe(1);
    expect(plan.nextExternalChanges.operations[0]?.action).toBe("ADD_COURSE");
    expect(plan.nextExternalChanges.operations[1]?.action).toBe("ADD_GRADE");
  });

  it("enforces the 100% cap per course across existing grades and new candidates", () => {
    const courseSyncId = buildGraderCourseExternalId(101);
    const plan = planGraderEvaluationsSync({
      events: [
        makeEvent({ id: "e1", date: "2026-05-01T08:00:00-04:00", weightPercent: 25 }),
        makeEvent({ id: "e2", date: "2026-05-02T08:00:00-04:00", weightPercent: 20 }),
      ],
      currentCourses: [makeCourse(101, "Cálculo II")],
      existingGraderCourses: [{ syncId: courseSyncId, title: "Cálculo II", uc: 4 }],
      existingGraderGrades: [
        {
          syncId: "existing-1",
          courseSyncId,
          title: "Quiz previo",
          weightingPercentage: 70,
        },
      ],
      pendingExternalChanges: null,
      nowMillis: 3000,
    });

    expect(plan.evaluationsToCreate).toHaveLength(1);
    expect(plan.evaluationsToCreate[0]?.syncId).toBe(buildGraderEvaluationExternalId("e1"));
    expect(plan.skippedOverWeightLimit).toHaveLength(1);
    expect(plan.skippedOverWeightLimit[0]?.eventId).toBe("e2");
  });

  it("deduplicates existing evaluations regardless of Grader edits and never emits UPDATE_GRADE or DELETE_GRADE", () => {
    const courseSyncId = buildGraderCourseExternalId(101);
    const evalSyncId = buildGraderEvaluationExternalId("ev-1");
    const plan = planGraderEvaluationsSync({
      events: [
        makeEvent({
          id: "ev-1",
          title: "Parcial 1 (editado en M7.5)",
          description: "Capítulos 1-3",
          weightPercent: 35,
          updatedAt: "2026-05-01T10:00:00.000Z",
        }),
      ],
      currentCourses: [makeCourse(101, "Cálculo II")],
      existingGraderCourses: [{ syncId: courseSyncId, title: "Cálculo II", uc: 4 }],
      existingGraderGrades: [
        {
          syncId: evalSyncId,
          courseSyncId,
          title: "Parcial 1 (editado en Grader)",
          description: "Desc en Grader",
          gradePercentage: 85,
          weightingPercentage: 25,
          updatedAtEpochMillis: Date.parse("2026-05-10T12:00:00.000Z"),
        },
        {
          syncId: "deleted-in-m7",
          courseSyncId,
          title: "Tarea vieja",
          weightingPercentage: 10,
        },
      ],
      pendingExternalChanges: null,
      nowMillis: 4000,
    });

    expect(plan.coursesToCreate).toHaveLength(0);
    expect(plan.evaluationsToCreate).toHaveLength(0);
    expect(plan.skippedExistingCount).toBe(1);
    expect(plan.nextExternalChanges.operations).toHaveLength(0);
    expect(plan.nextExternalChanges.operations.some((op) => op.action === "UPDATE_GRADE")).toBe(
      false,
    );
    expect(plan.nextExternalChanges.operations.some((op) => op.action === "DELETE_GRADE")).toBe(
      false,
    );
  });

  it("recreates evaluations missing from grades.json even when an unprocessed ADD_GRADE exists in external_changes.json", () => {
    const courseSyncId = buildGraderCourseExternalId(101);
    const evalSyncId = buildGraderEvaluationExternalId("ev-pending");
    const plan = planGraderEvaluationsSync({
      events: [
        makeEvent({ id: "ev-pending", title: "Parcial Pendiente", weightPercent: 25 }),
        makeEvent({ id: "ev-new", title: "Parcial Nuevo", weightPercent: 20 }),
      ],
      currentCourses: [makeCourse(101, "Cálculo II")],
      existingGraderCourses: [{ syncId: courseSyncId, title: "Cálculo II", uc: 4 }],
      existingGraderGrades: [
        {
          syncId: "existing-other",
          courseSyncId,
          title: "Quiz previo",
          weightingPercentage: 55,
        },
      ],
      pendingExternalChanges: {
        schemaVersion: 1,
        description: "desc",
        operations: [
          {
            opId: "pending-add-1",
            timestampEpochMillis: 100,
            sourceApp: "modulo7",
            action: "ADD_GRADE",
            syncId: evalSyncId,
            courseSyncId,
            title: "Parcial Pendiente",
            weightingPercentage: 25,
          },
        ],
        processedOperations: [],
      },
      nowMillis: 5000,
    });

    expect(plan.skippedExistingCount).toBe(0);
    expect(plan.skippedOverWeightLimit).toHaveLength(0);
    expect(plan.evaluationsToCreate).toHaveLength(2);
    expect(plan.evaluationsToCreate[0]).toMatchObject({
      action: "ADD_GRADE",
      syncId: buildGraderEvaluationExternalId("ev-new"),
      courseSyncId,
      weightingPercentage: 20,
      gradePercentage: null,
    });
    expect(plan.evaluationsToCreate[1]).toMatchObject({
      action: "ADD_GRADE",
      syncId: evalSyncId,
      courseSyncId,
      weightingPercentage: 25,
      gradePercentage: null,
    });
    // The stale unprocessed ADD_GRADE for ev-pending is replaced rather than duplicated.
    expect(plan.nextExternalChanges.operations).toHaveLength(2);
    expect(plan.nextExternalChanges.operations.some((op) => op.opId === "pending-add-1")).toBe(
      false,
    );
  });

  it("recreates evaluations missing from grades.json when a processed ADD_GRADE remains in external_changes.json", () => {
    const courseSyncId = buildGraderCourseExternalId(101);
    const evalSyncId = buildGraderEvaluationExternalId("ev-deleted");
    const plan = planGraderEvaluationsSync({
      events: [makeEvent({ id: "ev-deleted", title: "Parcial Borrado", weightPercent: 30 })],
      currentCourses: [makeCourse(101, "Cálculo II")],
      existingGraderCourses: [{ syncId: courseSyncId, title: "Cálculo II", uc: 4 }],
      existingGraderGrades: [
        {
          syncId: "existing-other",
          courseSyncId,
          title: "Quiz previo",
          weightingPercentage: 70,
        },
      ],
      pendingExternalChanges: {
        schemaVersion: 1,
        description: "desc",
        operations: [
          {
            opId: "old-processed-add-1",
            timestampEpochMillis: 100,
            sourceApp: "modulo7",
            action: "ADD_GRADE",
            syncId: evalSyncId,
            courseSyncId,
            title: "Parcial Borrado",
            weightingPercentage: 30,
          },
        ],
        processedOperations: [
          {
            opId: "old-processed-add-1",
            action: "ADD_GRADE",
            sourceApp: "modulo7",
            status: "APPLIED",
            entitySyncId: evalSyncId,
            processedAtEpochMillis: 200,
          },
        ],
      },
      nowMillis: 5500,
    });

    expect(plan.skippedExistingCount).toBe(0);
    expect(plan.skippedOverWeightLimit).toHaveLength(0);
    expect(plan.evaluationsToCreate).toHaveLength(1);
    expect(plan.evaluationsToCreate[0]).toMatchObject({
      action: "ADD_GRADE",
      syncId: evalSyncId,
      courseSyncId,
      weightingPercentage: 30,
      gradePercentage: null,
    });
    expect(plan.evaluationsToCreate[0]?.opId).not.toBe("old-processed-add-1");
    expect(plan.nextExternalChanges.operations).toHaveLength(2);
    expect(plan.nextExternalChanges.operations[0]?.opId).toBe("old-processed-add-1");
    expect(plan.nextExternalChanges.operations[1]?.opId).toBe(plan.evaluationsToCreate[0]?.opId);
  });

  it("recreates missing courses and evaluations when deleted from Grader", () => {
    const courseSyncId = buildGraderCourseExternalId(101);
    const plan = planGraderEvaluationsSync({
      events: [
        makeEvent({ id: "ev-kept", title: "Quiz existente", weightPercent: 20 }),
        makeEvent({ id: "ev-deleted-in-grader", title: "Parcial borrado", weightPercent: 30 }),
      ],
      currentCourses: [makeCourse(101, "Cálculo II")],
      existingGraderCourses: [],
      existingGraderGrades: [
        {
          syncId: buildGraderEvaluationExternalId("ev-kept"),
          courseSyncId,
          title: "Quiz existente",
          weightingPercentage: 20,
        },
      ],
      pendingExternalChanges: null,
      nowMillis: 6000,
    });

    expect(plan.skippedExistingCount).toBe(1);
    expect(plan.coursesToCreate).toHaveLength(1);
    expect(plan.coursesToCreate[0]).toMatchObject({
      action: "ADD_COURSE",
      syncId: courseSyncId,
      title: "Cálculo II",
    });
    expect(plan.evaluationsToCreate).toHaveLength(1);
    expect(plan.evaluationsToCreate[0]).toMatchObject({
      action: "ADD_GRADE",
      syncId: buildGraderEvaluationExternalId("ev-deleted-in-grader"),
      courseSyncId,
      weightingPercentage: 30,
      gradePercentage: null,
    });
    expect(plan.nextExternalChanges.operations.map((op) => op.action)).toEqual([
      "ADD_COURSE",
      "ADD_GRADE",
    ]);
  });

  it("recreates a course when a DELETE_COURSE op is pending in external_changes.json", () => {
    const courseSyncId = buildGraderCourseExternalId(101);
    const plan = planGraderCoursesSync({
      currentCourses: [makeCourse(101, "Cálculo II")],
      existingGraderCourses: [{ syncId: courseSyncId, title: "Cálculo II", uc: 4 }],
      pendingExternalChanges: {
        schemaVersion: 1,
        description: "desc",
        operations: [
          {
            opId: "del-course-1",
            timestampEpochMillis: 100,
            sourceApp: "grader",
            action: "DELETE_COURSE",
            syncId: courseSyncId,
          },
        ],
        processedOperations: [],
      },
      nowMillis: 7000,
    });

    expect(plan.coursesToCreate).toHaveLength(1);
    expect(plan.coursesToCreate[0]).toMatchObject({
      action: "ADD_COURSE",
      syncId: courseSyncId,
      title: "Cálculo II",
    });
  });
});
