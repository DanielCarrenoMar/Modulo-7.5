import type { CanvasCourse, CustomCalendarEvent, GraderExternalChangesFile } from "@modulo7/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildExtractedEventId,
  persistCourseExtractedEvents,
  resolveReusedExtractedEventIds,
} from "../../features/ai/extractEvents/autoExtractService.ts";
import { setLinkedGraderFile, updateGraderSyncConfig } from "../external/grader/graderService.ts";
import {
  applyCustomCalendarEventEdits,
  createCustomCalendarEvent,
  editCustomCalendarEvent,
  softDeleteCustomCalendarEvents,
} from "./calendarEventEditor.ts";
import { localCalendarRepository } from "./localCalendarRepository.ts";

function linkProdGrader(): void {
  const folderPath = "Grader com.app.grader/data";
  setLinkedGraderFile({
    variant: "prod",
    fileKind: "externalChanges",
    fileId: "prod-ext",
    name: "external_changes.json",
    mimeType: "application/json",
    folderPath,
    linkedAt: "2026-12-01T00:00:00.000Z",
  });
  setLinkedGraderFile({
    variant: "prod",
    fileKind: "courses",
    fileId: "prod-courses",
    name: "courses.json",
    mimeType: "application/json",
    folderPath,
    linkedAt: "2026-12-01T00:00:00.000Z",
  });
  setLinkedGraderFile({
    variant: "prod",
    fileKind: "grades",
    fileId: "prod-grades",
    name: "grades.json",
    mimeType: "application/json",
    folderPath,
    linkedAt: "2026-12-01T00:00:00.000Z",
  });
  updateGraderSyncConfig({ syncCoursesEnabled: true, syncEvaluationsEnabled: true });
}

describe("calendarEventEditor central mutation system", () => {
  beforeEach(() => {
    localStorage.setItem(
      "modulo7:google-drive-session",
      JSON.stringify({
        accessToken: "ya29.test-token",
        expiresAt: Date.now() + 3_600_000,
      }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.removeItem("modulo7:google-drive-session");
    localStorage.removeItem("modulo7:grader-integrations");
    localStorage.removeItem("modulo7:grader-linked-files");
    localStorage.removeItem("modulo7:grader-sync-config");
  });

  it("generates monotonic updatedAt centrally across create, edit, and soft-delete", async () => {
    const fixedNowMs = Date.parse("2026-12-26T12:00:00.000Z");

    const created = await createCustomCalendarEvent(
      {
        courseId: 101,
        courseName: "Cálculo II",
        title: "Parcial 1",
        date: "2027-01-20",
        weightPercent: 25,
      },
      { nowMillis: fixedNowMs, shouldSyncWithServer: false },
    );

    expect(created.id).toMatch(/^manual-/);
    expect(created.updatedAt).toBe("2026-12-26T12:00:00.000Z");
    expect(created.deletedAt).toBeNull();

    // Even if edited at the exact same millisecond, updatedAt advances strictly by +1ms.
    const edited = await editCustomCalendarEvent(
      {
        id: created.id,
        courseId: 101,
        courseName: "Cálculo II",
        title: "Parcial 1 (editado)",
        date: "2027-01-20",
        weightPercent: 30,
        description: "Capítulos 1 y 2",
        fileOrigin: null,
      },
      { nowMillis: fixedNowMs, shouldSyncWithServer: false },
    );

    expect(edited.updatedAt).toBe("2026-12-26T12:00:00.001Z");
    expect(edited.deletedAt).toBeNull();

    const deleted = await softDeleteCustomCalendarEvents([edited], {
      nowMillis: fixedNowMs,
      shouldSyncWithServer: false,
    });
    expect(deleted).toHaveLength(1);
    expect(deleted[0]?.updatedAt).toBe("2026-12-26T12:00:00.002Z");
    expect(deleted[0]?.deletedAt).toBe("2026-12-26T12:00:00.002Z");
  });

  it("keeps local edits without letting Grader overwrite them and without emitting UPDATE_GRADE", async () => {
    linkProdGrader();

    const graderUpdatedMs = Date.parse("2026-12-26T15:00:00.000Z");
    const editNowMs = Date.parse("2026-12-26T12:00:00.000Z");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (init?.method === "PATCH") {
        throw new Error("Should not PATCH existing Grader evaluation");
      }
      if (url.includes("prod-courses")) {
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            items: [{ syncId: "m7_course_101", title: "Cálculo II", uc: 4 }],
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
                syncId: "m7_eval_ev-1",
                courseSyncId: "m7_course_101",
                title: "Parcial Viejo en Grader",
                description: "Desc en Grader",
                weightingPercentage: 25,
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

    const result = await applyCustomCalendarEventEdits({
      events: [
        {
          id: "ev-1",
          courseId: 101,
          courseName: "Cálculo II",
          title: "Parcial Editado",
          date: "2027-02-01T08:00:00-04:00",
          weightPercent: 25,
          description: "Desc nueva",
          fileOrigin: "file-1",
        },
      ],
      currentCourses: [{ id: 101, name: "Cálculo II", course_code: "CAL2" }],
      shouldSyncWithServer: false,
      nowMillis: editNowMs,
    });

    expect(result.savedEvents[0]).toMatchObject({
      id: "ev-1",
      title: "Parcial Editado",
      description: "Desc nueva",
      updatedAt: "2026-12-26T12:00:00.000Z",
    });

    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalled();
    });
    expect(fetchSpy.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);

    const snapshot = await localCalendarRepository.getSnapshot();
    expect(snapshot.customEvents.find((event) => event.id === "ev-1")).toMatchObject({
      title: "Parcial Editado",
      description: "Desc nueva",
    });
  });

  it("emits ADD_GRADE when editing a local event to add a valid weight not yet in Grader", async () => {
    linkProdGrader();

    const writtenPayloads: GraderExternalChangesFile[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (init?.method === "PATCH") {
        writtenPayloads.push(JSON.parse(String(init.body)) as GraderExternalChangesFile);
        return new Response("{}", { status: 200 });
      }
      if (url.includes("prod-courses")) {
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            items: [{ syncId: "m7_course_101", title: "Cálculo II", uc: 4 }],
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
          operations: [],
          processedOperations: [],
        }),
        { status: 200 },
      );
    });

    await applyCustomCalendarEventEdits({
      events: [
        {
          id: "ev-new-weight",
          courseId: 101,
          courseName: "Cálculo II",
          title: "Quiz con Peso",
          date: "2027-02-01T08:00:00-04:00",
          weightPercent: 15,
          description: "Desc nueva",
          fileOrigin: "file-1",
        },
      ],
      currentCourses: [{ id: 101, name: "Cálculo II", course_code: "CAL2" }],
      shouldSyncWithServer: false,
      nowMillis: Date.parse("2026-12-26T12:00:00.000Z"),
    });

    await vi.waitFor(() => {
      expect(writtenPayloads).toHaveLength(1);
    });

    expect(writtenPayloads[0]?.operations).toHaveLength(1);
    expect(writtenPayloads[0]?.operations[0]).toMatchObject({
      action: "ADD_GRADE",
      syncId: "m7_eval_ev-new-weight",
      courseSyncId: "m7_course_101",
      title: "Quiz con Peso",
      description: "Desc nueva",
      weightingPercentage: 15,
      gradePercentage: null,
    });
  });

  it("reuses existing event IDs when AI enriches titles/descriptions and deduplicates against Grader without ADD_GRADE or UPDATE_GRADE", async () => {
    linkProdGrader();

    const course: CanvasCourse = {
      id: 303,
      name: "Ciberseguridad",
      course_code: "CS-303",
      is_favorite: true,
    };

    const writtenPayloads: GraderExternalChangesFile[] = [];
    let currentExternalChanges: GraderExternalChangesFile = {
      schemaVersion: 1,
      description: "desc",
      operations: [],
      processedOperations: [],
    };
    const graderGrades: Array<{
      syncId: string;
      courseSyncId: string;
      title: string;
      description: string;
      weightingPercentage: number;
      updatedAtEpochMillis: number;
    }> = [];

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (init?.method === "PATCH") {
        const body = JSON.parse(String(init.body)) as GraderExternalChangesFile;
        writtenPayloads.push(body);
        currentExternalChanges = body;
        return new Response("{}", { status: 200 });
      }
      if (url.includes("prod-courses")) {
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            items: [{ syncId: "m7_course_303", title: "Ciberseguridad", uc: 4 }],
          }),
          { status: 200 },
        );
      }
      if (url.includes("prod-grades")) {
        return new Response(JSON.stringify({ schemaVersion: 1, items: graderGrades }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify(currentExternalChanges), { status: 200 });
    });

    // Step 1: Initial deterministic extraction totaling 100% of the course.
    const initialEvents = await persistCourseExtractedEvents({
      course,
      fileOrigin: "file-plan",
      evaluations: [
        {
          title: "Resolución de problemas",
          date: "2027-01-15",
          weightPercent: 40,
          notes: "Semana 2",
        },
        {
          title: "Proyecto",
          date: "2027-03-10",
          weightPercent: 60,
          notes: "Semana 10",
        },
      ],
      scheduleBlocks: [],
      courseColorById: { 303: "#2A7F62" },
    });

    await vi.waitFor(() => {
      expect(writtenPayloads).toHaveLength(1);
    });
    expect(writtenPayloads[0]?.operations.map((op) => op.action)).toEqual([
      "ADD_GRADE",
      "ADD_GRADE",
    ]);

    // Simulate Grader consuming external_changes.json into grades.json (course is now at 100%).
    const appliedAtMs = Date.parse(initialEvents[0]!.updatedAt!) - 1000;
    for (const op of currentExternalChanges.operations) {
      if (op.action === "ADD_GRADE" && op.syncId && op.courseSyncId && op.weightingPercentage) {
        graderGrades.push({
          syncId: op.syncId,
          courseSyncId: op.courseSyncId,
          title: op.title ?? "",
          description: op.description ?? "",
          weightingPercentage: op.weightingPercentage,
          updatedAtEpochMillis: appliedAtMs,
        });
      }
    }
    currentExternalChanges = {
      schemaVersion: 1,
      description: "desc",
      operations: [],
      processedOperations: [],
    };
    const fetchCallsBeforeRescan = fetchSpy.mock.calls.length;

    // Step 2: Rescan with AI enrichment that changes both titles and descriptions.
    const enrichedEvents = await persistCourseExtractedEvents({
      course,
      fileOrigin: "file-plan",
      evaluations: [
        {
          title: "Práctica 1: Ética Hacker y CTI",
          date: "2027-01-15",
          weightPercent: 40,
          notes: "Semana 2: Análisis de amenazas e inteligencia cibernética.",
        },
        {
          title: "Proyecto Final: Auditoría de Red",
          date: "2027-03-10",
          weightPercent: 60,
          notes: "Semana 10: Informe técnico y defensa.",
        },
      ],
      scheduleBlocks: [],
      courseColorById: { 303: "#2A7F62" },
    });

    // Must reuse exact original IDs with zero tombstones.
    expect(enrichedEvents.map((event) => event.id)).toEqual(initialEvents.map((event) => event.id));
    const snapshot = await localCalendarRepository.getSnapshot();
    expect(snapshot.customEvents).toHaveLength(2);
    expect(snapshot.customEvents.every((event) => event.deletedAt === null)).toBe(true);

    // Must deduplicate against grades.json: no duplicate ADD_GRADE and no UPDATE_GRADE.
    await vi.waitFor(() => {
      expect(fetchSpy.mock.calls.length).toBeGreaterThan(fetchCallsBeforeRescan);
    });
    expect(writtenPayloads).toHaveLength(1);
  });
});

describe("resolveReusedExtractedEventIds", () => {
  const existingEvents: CustomCalendarEvent[] = [
    {
      id: "303-file-1-1-quiz-1",
      courseId: 303,
      courseName: "Ciberseguridad",
      title: "Quiz 1",
      date: "2027-01-10T08:00:00-04:00",
      weightPercent: 10,
      fileOrigin: "file-1",
      deletedAt: null,
    },
    {
      id: "303-file-1-2-parcial-1",
      courseId: 303,
      courseName: "Ciberseguridad",
      title: "Parcial 1",
      date: "2027-02-10T08:00:00-04:00",
      weightPercent: 25,
      fileOrigin: "file-1",
      deletedAt: null,
    },
    {
      id: "303-file-1-3-taller-1",
      courseId: 303,
      courseName: "Ciberseguridad",
      title: "Taller 1",
      date: "2027-02-10T10:00:00-04:00",
      weightPercent: 15,
      fileOrigin: "file-1",
      deletedAt: null,
    },
    {
      id: "303-other-file-1-parcial-1",
      courseId: 303,
      courseName: "Ciberseguridad",
      title: "Parcial 1",
      date: "2027-02-10T08:00:00-04:00",
      weightPercent: 25,
      fileOrigin: "file-2",
      deletedAt: null,
    },
    {
      id: "303-file-1-deleted",
      courseId: 303,
      courseName: "Ciberseguridad",
      title: "Borrado",
      date: "2027-04-01T00:00:00-04:00",
      weightPercent: 20,
      fileOrigin: "file-1",
      deletedAt: "2026-12-01T00:00:00.000Z",
    },
  ];

  it("matches by date + weight even when past evaluations drop out and indices shift", () => {
    const ids = resolveReusedExtractedEventIds(
      303,
      "file-1",
      [
        {
          title: "Parcial 1: Criptografía",
          date: "2027-02-10T00:00:00-04:00",
          weightPercent: 25,
          fallbackId: "303-file-1-1-parcial-1-criptografia",
        },
        {
          title: "Taller de Pentesting",
          date: "2027-02-10T00:00:00-04:00",
          weightPercent: 15,
          fallbackId: "303-file-1-2-taller-de-pentesting",
        },
      ],
      existingEvents,
    );

    expect(ids).toEqual(["303-file-1-2-parcial-1", "303-file-1-3-taller-1"]);
  });

  it("matches rescheduled evaluations by normalized title + weight and ignores deleted or other-origin events", () => {
    const ids = resolveReusedExtractedEventIds(
      303,
      "file-1",
      [
        {
          title: "Quiz 1",
          date: "2027-01-18T00:00:00-04:00",
          weightPercent: 10,
          fallbackId: "303-file-1-1-quiz-1-new",
        },
        {
          title: "Evaluación Nueva",
          date: "2027-04-01T00:00:00-04:00",
          weightPercent: 20,
          fallbackId: "303-file-1-2-evaluacion-nueva",
        },
      ],
      existingEvents,
    );

    expect(ids).toEqual(["303-file-1-1-quiz-1", "303-file-1-2-evaluacion-nueva"]);
  });

  it("generates stable title-independent extracted IDs across deterministic and AI-enriched titles", () => {
    const deterministicId = buildExtractedEventId(
      3496,
      "file-363275",
      "2027-01-07T14:00:00-04:00",
      10,
      "Tall2",
    );
    const aiEnrichedId = buildExtractedEventId(
      3496,
      "file-363275",
      "2027-01-07",
      10,
      "Taller 2: Pronóstico y Regresión",
    );

    expect(deterministicId).toBe("3496-file-363275-2027-01-07-w10");
    expect(aiEnrichedId).toBe(deterministicId);
    expect(
      buildExtractedEventId(3496, "file-363275", "2027-01-07", 2.5, "Pry0"),
    ).toBe("3496-file-363275-2027-01-07-w2_5");
  });
});
