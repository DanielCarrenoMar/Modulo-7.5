import { describe, expect, it } from "vitest";
import {
  buildGraderCourseExternalId,
  buildGraderEvaluationExternalId,
  isSyncableGraderEvaluation,
  parseGraderEvaluationEventId,
  planGraderCoursesSync,
  planGraderEvaluationsPull,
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

  it("updates changed title/description/weight without overwriting gradePercentage or emitting deletes", () => {
    const courseSyncId = buildGraderCourseExternalId(101);
    const evalSyncId = buildGraderEvaluationExternalId("ev-1");
    const plan = planGraderEvaluationsSync({
      events: [
        makeEvent({
          id: "ev-1",
          title: "Parcial 1 (actualizado)",
          description: "Capítulos 1-3",
          weightPercent: 35,
        }),
      ],
      currentCourses: [makeCourse(101, "Cálculo II")],
      existingGraderCourses: [{ syncId: courseSyncId, title: "Cálculo II", uc: 4 }],
      existingGraderGrades: [
        {
          syncId: evalSyncId,
          courseSyncId,
          title: "Parcial 1",
          description: "Temas 1 y 2",
          gradePercentage: 85,
          weightingPercentage: 25,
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

    expect(plan.evaluationsToUpdate).toHaveLength(1);
    expect(plan.evaluationsToUpdate[0]).toMatchObject({
      action: "UPDATE_GRADE",
      syncId: evalSyncId,
      title: "Parcial 1 (actualizado)",
      description: "Capítulos 1-3",
      weightingPercentage: 35,
    });
    expect("gradePercentage" in (plan.evaluationsToUpdate[0] ?? {})).toBe(false);
    expect(plan.nextExternalChanges.operations.some((op) => op.action === "DELETE_GRADE")).toBe(false);
  });

  it("blocks weight update over 100% while still updating metadata if changed", () => {
    const courseSyncId = buildGraderCourseExternalId(101);
    const evalSyncId = buildGraderEvaluationExternalId("ev-1");
    const plan = planGraderEvaluationsSync({
      events: [
        makeEvent({
          id: "ev-1",
          title: "Parcial 1 Renamed",
          description: "Nueva desc",
          weightPercent: 50,
        }),
      ],
      currentCourses: [makeCourse(101, "Cálculo II")],
      existingGraderCourses: [{ syncId: courseSyncId, title: "Cálculo II", uc: 4 }],
      existingGraderGrades: [
        {
          syncId: evalSyncId,
          courseSyncId,
          title: "Parcial 1",
          description: "Vieja desc",
          weightingPercentage: 25,
        },
        {
          syncId: "other-eval",
          courseSyncId,
          title: "Final",
          weightingPercentage: 65,
        },
      ],
      pendingExternalChanges: null,
      nowMillis: 5000,
    });

    expect(plan.skippedOverWeightLimit).toHaveLength(1);
    expect(plan.evaluationsToUpdate).toHaveLength(1);
    expect(plan.evaluationsToUpdate[0]).toMatchObject({
      action: "UPDATE_GRADE",
      syncId: evalSyncId,
      title: "Parcial 1 Renamed",
      description: "Nueva desc",
      weightingPercentage: 25,
    });
  });

  it("parses only valid m7_eval_ syncIds", () => {
    expect(parseGraderEvaluationEventId("m7_eval_ev-1")).toBe("ev-1");
    expect(parseGraderEvaluationEventId("m7_eval_")).toBeNull();
    expect(parseGraderEvaluationEventId("manual-grader-1")).toBeNull();
    expect(parseGraderEvaluationEventId("m7_course_101")).toBeNull();
    expect(parseGraderEvaluationEventId(null)).toBeNull();
    expect(parseGraderEvaluationEventId(undefined)).toBeNull();
  });

  it("pulls newer edits from Grader only for active m7_eval_ events without bouncing updates", () => {
    const courseSyncId = buildGraderCourseExternalId(101);
    const localUpdatedMs = Date.parse("2026-05-01T10:00:00.000Z");
    const graderUpdatedMs = Date.parse("2026-05-02T12:00:00.000Z");

    const plan = planGraderEvaluationsSync({
      events: [
        makeEvent({
          id: "ev-1",
          title: "Parcial 1",
          description: "Vieja desc",
          weightPercent: 25,
          fileOrigin: "programa.pdf",
          updatedAt: new Date(localUpdatedMs).toISOString(),
        }),
        makeEvent({
          id: "ev-deleted",
          title: "Eliminada",
          weightPercent: 10,
          updatedAt: new Date(localUpdatedMs).toISOString(),
          deletedAt: "2026-05-01T11:00:00.000Z",
        }),
      ],
      currentCourses: [makeCourse(101, "Cálculo II")],
      existingGraderCourses: [{ syncId: courseSyncId, title: "Cálculo II", uc: 4 }],
      existingGraderGrades: [
        {
          syncId: buildGraderEvaluationExternalId("ev-1"),
          courseSyncId,
          title: "Parcial 1 (editado en Grader)",
          description: "",
          weightingPercentage: 30,
          gradePercentage: 90,
          updatedAtEpochMillis: graderUpdatedMs,
        },
        {
          syncId: buildGraderEvaluationExternalId("ev-deleted"),
          courseSyncId,
          title: "No debe resucitar",
          weightingPercentage: 10,
          updatedAtEpochMillis: graderUpdatedMs,
        },
        {
          syncId: "manual-grader-grade",
          courseSyncId,
          title: "Quiz manual en Grader",
          weightingPercentage: 15,
          updatedAtEpochMillis: graderUpdatedMs,
        },
      ],
      pendingExternalChanges: null,
      nowMillis: 6000,
    });

    expect(plan.evaluationsToPull).toHaveLength(1);
    expect(plan.evaluationsToPull[0]).toMatchObject({
      id: "ev-1",
      courseId: 101,
      courseName: "Cálculo II",
      date: "2026-05-10T08:00:00-04:00",
      fileOrigin: "programa.pdf",
      title: "Parcial 1 (editado en Grader)",
      weightPercent: 30,
      updatedAt: new Date(graderUpdatedMs).toISOString(),
      deletedAt: null,
    });
    expect("description" in (plan.evaluationsToPull[0] ?? {})).toBe(false);
    expect(plan.evaluationsToUpdate).toHaveLength(0);
    expect(plan.evaluationsToCreate).toHaveLength(0);
    expect(plan.skippedUnchangedCount).toBe(1);
  });

  it("skips pull when M7.5 is newer, when pending external_changes exist, or when only gradePercentage changed", () => {
    const t1 = Date.parse("2026-05-01T10:00:00.000Z");
    const t2 = Date.parse("2026-05-02T10:00:00.000Z");

    const pullResult = planGraderEvaluationsPull({
      events: [
        makeEvent({
          id: "ev-m7-newer",
          title: "Título M7.5",
          weightPercent: 25,
          updatedAt: new Date(t2).toISOString(),
        }),
        makeEvent({
          id: "ev-pending",
          title: "Pendiente",
          weightPercent: 20,
          updatedAt: new Date(t1).toISOString(),
        }),
        makeEvent({
          id: "ev-only-score",
          title: "Solo nota",
          description: "Desc",
          weightPercent: 30,
          updatedAt: new Date(t1).toISOString(),
        }),
      ],
      existingGraderGrades: [
        {
          syncId: buildGraderEvaluationExternalId("ev-m7-newer"),
          courseSyncId: buildGraderCourseExternalId(101),
          title: "Título viejo Grader",
          weightingPercentage: 25,
          updatedAtEpochMillis: t1,
        },
        {
          syncId: buildGraderEvaluationExternalId("ev-pending"),
          courseSyncId: buildGraderCourseExternalId(101),
          title: "Título desactualizado en grades.json",
          weightingPercentage: 20,
          updatedAtEpochMillis: t2,
        },
        {
          syncId: buildGraderEvaluationExternalId("ev-only-score"),
          courseSyncId: buildGraderCourseExternalId(101),
          title: "Solo nota",
          description: "Desc",
          weightingPercentage: 30,
          gradePercentage: 95,
          updatedAtEpochMillis: t2,
        },
      ],
      pendingExternalChanges: {
        schemaVersion: 1,
        description: "desc",
        operations: [
          {
            opId: "pending-upd",
            timestampEpochMillis: t2,
            sourceApp: "modulo7",
            action: "UPDATE_GRADE",
            syncId: buildGraderEvaluationExternalId("ev-pending"),
            title: "Pendiente",
            weightingPercentage: 20,
          },
        ],
        processedOperations: [],
      },
    });

    expect(pullResult.evaluationsToPull).toEqual([]);
  });
});
