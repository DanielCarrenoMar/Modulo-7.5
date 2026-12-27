import type { CanvasCourse, CustomCalendarEvent, GraderExternalChangesFile } from "@modulo7/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { localCalendarRepository } from "../../sync/localCalendarRepository.ts";
import { addGraderIntegration, setLinkedGraderFile } from "./graderService.ts";
import { syncCurrentCoursesToGrader, syncEvaluationsToGrader } from "./graderSyncService.ts";

function linkVariant(variant: "prod" | "debug"): void {
  const folderPath =
    variant === "prod" ? "Grader com.app.grader/data" : "Grader com.app.grader.debug/data";
  setLinkedGraderFile({
    variant,
    fileKind: "externalChanges",
    fileId: `${variant}-ext`,
    name: "external_changes.json",
    mimeType: "application/json",
    folderPath,
    linkedAt: "2026-12-01T00:00:00.000Z",
  });
  setLinkedGraderFile({
    variant,
    fileKind: "courses",
    fileId: `${variant}-courses`,
    name: "courses.json",
    mimeType: "application/json",
    folderPath,
    linkedAt: "2026-12-01T00:00:00.000Z",
  });
  setLinkedGraderFile({
    variant,
    fileKind: "grades",
    fileId: `${variant}-grades`,
    name: "grades.json",
    mimeType: "application/json",
    folderPath,
    linkedAt: "2026-12-01T00:00:00.000Z",
  });
}

describe("graderSyncService", () => {
  beforeEach(() => {
    localStorage.setItem(
      "modulo7:google-drive-session",
      JSON.stringify({
        accessToken: "ya29.test-token",
        expiresAt: Date.now() + 3_600_000,
      }),
    );
    // Explicitly ensure Drive document duplication is disabled.
    localStorage.setItem("modulo7:google-drive-duplication-enabled", "false");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.removeItem("modulo7:google-drive-session");
    localStorage.removeItem("modulo7:google-drive-duplication-enabled");
    localStorage.removeItem("modulo7:grader-integrations");
    localStorage.removeItem("modulo7:grader-linked-files");
    localStorage.removeItem("modulo7:grader-sync-config");
  });

  it("syncs missing favorite courses to all ready integrations and isolates errors", async () => {
    linkVariant("prod");
    linkVariant("debug");

    const writtenBodies = new Map<string, GraderExternalChangesFile>();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (init?.method === "PATCH") {
        const match = /\/files\/([^?]+)/.exec(url);
        const fileId = match?.[1] ?? "";
        writtenBodies.set(fileId, JSON.parse(String(init.body)) as GraderExternalChangesFile);
        return new Response("{}", { status: 200 });
      }
      if (url.includes("debug-courses")) {
        return new Response("Forbidden", { status: 403 });
      }
      if (url.includes("prod-courses")) {
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            items: [{ syncId: "m7_course_1", title: "Cálculo I", uc: 4 }],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          schemaVersion: 1,
          description: "desc",
          operations: [],
          processedOperations: [],
        }),
        { status: 200 },
      );
    });

    const courses: CanvasCourse[] = [
      { id: 1, name: "Cálculo I", course_code: "CAL1" },
      { id: 2, name: "Física I", course_code: "FIS1" },
    ];

    const summary = await syncCurrentCoursesToGrader(courses);
    expect(summary.variantsSynced).toEqual(["prod"]);
    expect(summary.integrationsSynced).toEqual(["prod"]);
    expect(summary.createdCount).toBe(1);
    expect(summary.skippedCount).toBe(1);
    expect(summary.errors).toHaveLength(1);
    expect(summary.errors[0]?.variant).toBe("debug");

    const written = writtenBodies.get("prod-ext");
    expect(written?.operations).toHaveLength(1);
    expect(written?.operations[0]).toMatchObject({
      action: "ADD_COURSE",
      syncId: "m7_course_2",
      title: "Física I",
    });
  });

  it("syncs multiple complete integrations simultaneously and skips incomplete ones", async () => {
    const mainIntegration = addGraderIntegration({
      label: "Grader Main",
      files: {
        externalChanges: {
          fileKind: "externalChanges",
          fileId: "m-ext",
          name: "external_changes.json",
          mimeType: "application/json",
          linkedAt: "2026-12-01T00:00:00.000Z",
        },
        courses: {
          fileKind: "courses",
          fileId: "m-courses",
          name: "courses.json",
          mimeType: "application/json",
          linkedAt: "2026-12-01T00:00:00.000Z",
        },
        grades: {
          fileKind: "grades",
          fileId: "m-grades",
          name: "grades.json",
          mimeType: "application/json",
          linkedAt: "2026-12-01T00:00:00.000Z",
        },
      },
    });
    const debugIntegration = addGraderIntegration({
      label: "Grader Debug",
      files: {
        externalChanges: {
          fileKind: "externalChanges",
          fileId: "d-ext",
          name: "external_changes.json",
          mimeType: "application/json",
          linkedAt: "2026-12-01T00:00:00.000Z",
        },
        courses: {
          fileKind: "courses",
          fileId: "d-courses",
          name: "courses.json",
          mimeType: "application/json",
          linkedAt: "2026-12-01T00:00:00.000Z",
        },
        grades: {
          fileKind: "grades",
          fileId: "d-grades",
          name: "grades.json",
          mimeType: "application/json",
          linkedAt: "2026-12-01T00:00:00.000Z",
        },
      },
    });
    // Incomplete integration (only 2/3 files) must not sync
    addGraderIntegration({
      label: "Grader Incompleta",
      files: {
        externalChanges: {
          fileKind: "externalChanges",
          fileId: "inc-ext",
          name: "external_changes.json",
          mimeType: "application/json",
          linkedAt: "2026-12-01T00:00:00.000Z",
        },
        courses: {
          fileKind: "courses",
          fileId: "inc-courses",
          name: "courses.json",
          mimeType: "application/json",
          linkedAt: "2026-12-01T00:00:00.000Z",
        },
      },
    });

    const writtenBodies = new Map<string, GraderExternalChangesFile>();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (init?.method === "PATCH") {
        const match = /\/files\/([^?]+)/.exec(url);
        const fileId = match?.[1] ?? "";
        writtenBodies.set(fileId, JSON.parse(String(init.body)) as GraderExternalChangesFile);
        return new Response("{}", { status: 200 });
      }
      if (url.includes("-courses")) {
        return new Response(JSON.stringify({ schemaVersion: 1, items: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          schemaVersion: 1,
          description: "desc",
          operations: [],
          processedOperations: [],
        }),
        { status: 200 },
      );
    });

    const summary = await syncCurrentCoursesToGrader([
      { id: 7, name: "Algoritmos", course_code: "ALG1" },
    ]);

    expect(summary.integrationsSynced).toEqual([mainIntegration.id, debugIntegration.id]);
    expect(writtenBodies.has("m-ext")).toBe(true);
    expect(writtenBodies.has("d-ext")).toBe(true);
    expect(writtenBodies.has("inc-ext")).toBe(false);
  });

  it("does not sync when Google session is inactive", async () => {
    localStorage.removeItem("modulo7:google-drive-session");
    linkVariant("prod");
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const summary = await syncCurrentCoursesToGrader([
      { id: 7, name: "Algoritmos", course_code: "ALG1" },
    ]);

    expect(summary.integrationsSynced).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("syncs evaluations with weight <= 100% and auto-creates missing M7.5 course", async () => {
    linkVariant("prod");

    const writtenPayloads: GraderExternalChangesFile[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (init?.method === "PATCH") {
        writtenPayloads.push(JSON.parse(String(init.body)) as GraderExternalChangesFile);
        return new Response("{}", { status: 200 });
      }
      if (url.includes("prod-courses")) {
        return new Response(JSON.stringify({ schemaVersion: 1, items: [] }), { status: 200 });
      }
      if (url.includes("prod-grades")) {
        return new Response(JSON.stringify({ schemaVersion: 1, items: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          schemaVersion: 1,
          description: "desc",
          operations: [],
          processedOperations: [],
        }),
        { status: 200 },
      );
    });

    const events: CustomCalendarEvent[] = [
      {
        id: "ev-1",
        courseId: 50,
        courseName: "Bases de Datos",
        title: "Proyecto 1",
        date: "2026-06-01T10:00:00-04:00",
        weightPercent: 60,
        description: "Diseño ER",
        deletedAt: null,
      },
      {
        id: "ev-2",
        courseId: 50,
        courseName: "Bases de Datos",
        title: "Proyecto 2",
        date: "2026-06-15T10:00:00-04:00",
        weightPercent: 50,
        deletedAt: null,
      },
    ];

    const summary = await syncEvaluationsToGrader({
      events,
      currentCourses: [{ id: 50, name: "Bases de Datos", course_code: "BD1" }],
    });

    expect(summary.variantsSynced).toEqual(["prod"]);
    expect(summary.integrationsSynced).toEqual(["prod"]);
    expect(summary.coursesCreatedCount).toBe(1);
    expect(summary.createdCount).toBe(1);
    expect(summary.skippedOverWeightLimit).toHaveLength(1);
    expect(summary.skippedOverWeightLimit[0]?.eventId).toBe("ev-2");

    expect(writtenPayloads).toHaveLength(1);
    expect(writtenPayloads[0]?.operations.map((op) => op.action)).toEqual([
      "ADD_COURSE",
      "ADD_GRADE",
    ]);
  });

  it("never pulls Grader changes into M7.5 and never emits UPDATE_GRADE for existing evaluations", async () => {
    linkVariant("prod");
    await localCalendarRepository.saveChanges({
      customEvents: [
        {
          id: "ev-one-way",
          courseId: 50,
          courseName: "Bases de Datos",
          title: "Parcial 1",
          date: "2026-06-01T10:00:00-04:00",
          weightPercent: 25,
          description: "Tema 1",
          fileOrigin: "plan.pdf",
          updatedAt: "2026-06-01T10:00:00.000Z",
          deletedAt: null,
        },
      ],
    });

    const graderUpdatedMs = Date.parse("2026-06-02T14:30:00.000Z");
    const writtenPayloads: GraderExternalChangesFile[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (init?.method === "PATCH") {
        writtenPayloads.push(JSON.parse(String(init.body)) as GraderExternalChangesFile);
        return new Response("{}", { status: 200 });
      }
      if (url.includes("prod-courses")) {
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            items: [{ syncId: "m7_course_50", title: "Bases de Datos", uc: 4 }],
          }),
          { status: 200 },
        );
      }
      if (url.includes("prod-grades")) {
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            items: [
              {
                syncId: "m7_eval_ev-one-way",
                courseSyncId: "m7_course_50",
                title: "Parcial 1 (editado en Grader)",
                description: "Temas 1 y 2",
                weightingPercentage: 30,
                gradePercentage: 88,
                updatedAtEpochMillis: graderUpdatedMs,
              },
              {
                syncId: "manual-grader-1",
                courseSyncId: "m7_course_50",
                title: "Quiz manual",
                weightingPercentage: 10,
                updatedAtEpochMillis: graderUpdatedMs,
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          schemaVersion: 1,
          description: "desc",
          operations: [],
          processedOperations: [],
        }),
        { status: 200 },
      );
    });

    const summary = await syncEvaluationsToGrader({
      currentCourses: [{ id: 50, name: "Bases de Datos", course_code: "BD1" }],
    });

    expect(summary.createdCount).toBe(0);
    expect(summary.skippedExistingCount).toBe(1);
    expect(writtenPayloads).toHaveLength(0);

    const snapshot = await localCalendarRepository.getSnapshot();
    expect(snapshot.customEvents).toHaveLength(1);
    expect(snapshot.customEvents[0]).toMatchObject({
      id: "ev-one-way",
      title: "Parcial 1",
      description: "Tema 1",
      weightPercent: 25,
      date: "2026-06-01T10:00:00-04:00",
      fileOrigin: "plan.pdf",
      updatedAt: "2026-06-01T10:00:00.000Z",
    });
  });

  it("recreates a deleted course and evaluation from M7.5 when missing in Grader", async () => {
    linkVariant("prod");

    const writtenBodies = new Map<string, GraderExternalChangesFile>();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (init?.method === "PATCH") {
        const match = /\/files\/([^?]+)/.exec(url);
        const fileId = match?.[1] ?? "";
        writtenBodies.set(fileId, JSON.parse(String(init.body)) as GraderExternalChangesFile);
        return new Response("{}", { status: 200 });
      }
      if (url.includes("prod-courses")) {
        return new Response(JSON.stringify({ schemaVersion: 1, items: [] }), { status: 200 });
      }
      if (url.includes("prod-grades")) {
        return new Response(JSON.stringify({ schemaVersion: 1, items: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          schemaVersion: 1,
          description: "desc",
          operations: [],
          processedOperations: [],
        }),
        { status: 200 },
      );
    });

    const courses: CanvasCourse[] = [{ id: 50, name: "Bases de Datos", course_code: "BD1" }];
    const coursesSummary = await syncCurrentCoursesToGrader(courses);
    expect(coursesSummary.createdCount).toBe(1);
    expect(writtenBodies.get("prod-ext")?.operations).toEqual([
      expect.objectContaining({
        action: "ADD_COURSE",
        syncId: "m7_course_50",
        title: "Bases de Datos",
      }),
    ]);

    writtenBodies.clear();
    const evaluationsSummary = await syncEvaluationsToGrader({
      events: [
        {
          id: "ev-recreate-1",
          courseId: 50,
          courseName: "Bases de Datos",
          title: "Parcial Recrear",
          date: "2026-06-05T10:00:00-04:00",
          weightPercent: 25,
          deletedAt: null,
        },
      ],
      currentCourses: courses,
    });

    expect(evaluationsSummary.coursesCreatedCount).toBe(1);
    expect(evaluationsSummary.createdCount).toBe(1);
    expect(writtenBodies.get("prod-ext")?.operations.map((op) => op.action)).toEqual([
      "ADD_COURSE",
      "ADD_GRADE",
    ]);
    expect(writtenBodies.get("prod-ext")?.operations[1]).toMatchObject({
      action: "ADD_GRADE",
      syncId: "m7_eval_ev-recreate-1",
      courseSyncId: "m7_course_50",
      title: "Parcial Recrear",
      weightingPercentage: 25,
      gradePercentage: null,
    });
  });

  it("recreates an evaluation missing from grades.json even if it already exists in external_changes.json", async () => {
    linkVariant("prod");

    const writtenBodies = new Map<string, GraderExternalChangesFile>();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (init?.method === "PATCH") {
        const match = /\/files\/([^?]+)/.exec(url);
        const fileId = match?.[1] ?? "";
        writtenBodies.set(fileId, JSON.parse(String(init.body)) as GraderExternalChangesFile);
        return new Response("{}", { status: 200 });
      }
      if (url.includes("prod-courses")) {
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            items: [{ syncId: "m7_course_50", title: "Bases de Datos", uc: 4 }],
          }),
          { status: 200 },
        );
      }
      if (url.includes("prod-grades")) {
        return new Response(JSON.stringify({ schemaVersion: 1, items: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          schemaVersion: 1,
          description: "desc",
          operations: [
            {
              opId: "old-add-grade-1",
              timestampEpochMillis: 100,
              sourceApp: "modulo7",
              action: "ADD_GRADE",
              syncId: "m7_eval_ev-missing-in-grades",
              courseSyncId: "m7_course_50",
              title: "Parcial 1",
              weightingPercentage: 25,
              gradePercentage: null,
            },
          ],
          processedOperations: [
            {
              opId: "old-add-grade-1",
              action: "ADD_GRADE",
              sourceApp: "modulo7",
              status: "APPLIED",
              entitySyncId: "m7_eval_ev-missing-in-grades",
              processedAtEpochMillis: 200,
            },
          ],
        }),
        { status: 200 },
      );
    });

    const summary = await syncEvaluationsToGrader({
      events: [
        {
          id: "ev-missing-in-grades",
          courseId: 50,
          courseName: "Bases de Datos",
          title: "Parcial 1",
          date: "2026-06-05T10:00:00-04:00",
          weightPercent: 25,
          deletedAt: null,
        },
      ],
      currentCourses: [{ id: 50, name: "Bases de Datos", course_code: "BD1" }],
    });

    expect(summary.createdCount).toBe(1);
    expect(summary.skippedExistingCount).toBe(0);
    const written = writtenBodies.get("prod-ext");
    expect(written?.operations).toHaveLength(2);
    expect(written?.operations[1]).toMatchObject({
      action: "ADD_GRADE",
      syncId: "m7_eval_ev-missing-in-grades",
      courseSyncId: "m7_course_50",
      title: "Parcial 1",
      weightingPercentage: 25,
      gradePercentage: null,
    });
    expect(written?.operations[1]?.opId).not.toBe("old-add-grade-1");
  });

  it("syncs multiple integrations independently by only creating missing evaluations in each", async () => {
    linkVariant("prod");
    linkVariant("debug");

    const writtenBodies = new Map<string, GraderExternalChangesFile>();
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (init?.method === "PATCH") {
        const match = /\/files\/([^?]+)/.exec(url);
        const fileId = match?.[1] ?? "";
        writtenBodies.set(fileId, JSON.parse(String(init.body)) as GraderExternalChangesFile);
        return new Response("{}", { status: 200 });
      }
      if (url.includes("-courses")) {
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            items: [{ syncId: "m7_course_50", title: "Bases de Datos", uc: 4 }],
          }),
          { status: 200 },
        );
      }
      if (url.includes("prod-grades")) {
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            items: [
              {
                syncId: "m7_eval_ev-multi",
                courseSyncId: "m7_course_50",
                title: "Proyecto Editado en Prod",
                weightingPercentage: 45,
                updatedAtEpochMillis: Date.parse("2026-06-03T12:00:00.000Z"),
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes("debug-grades")) {
        return new Response(JSON.stringify({ schemaVersion: 1, items: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          schemaVersion: 1,
          description: "desc",
          operations: [],
          processedOperations: [],
        }),
        { status: 200 },
      );
    });

    const summary = await syncEvaluationsToGrader({
      events: [
        {
          id: "ev-multi",
          courseId: 50,
          courseName: "Bases de Datos",
          title: "Proyecto M7.5",
          date: "2026-06-10T10:00:00-04:00",
          weightPercent: 40,
          updatedAt: "2026-06-01T10:00:00.000Z",
          deletedAt: null,
        },
      ],
      currentCourses: [{ id: 50, name: "Bases de Datos", course_code: "BD1" }],
    });

    expect(summary.integrationsSynced).toEqual(["prod", "debug"]);
    expect(summary.skippedExistingCount).toBe(1);
    expect(summary.createdCount).toBe(1);
    expect(writtenBodies.has("prod-ext")).toBe(false);
    expect(writtenBodies.get("debug-ext")?.operations).toHaveLength(1);
    expect(writtenBodies.get("debug-ext")?.operations[0]).toMatchObject({
      action: "ADD_GRADE",
      syncId: "m7_eval_ev-multi",
      title: "Proyecto M7.5",
      weightingPercentage: 40,
      gradePercentage: null,
    });
  });
});
