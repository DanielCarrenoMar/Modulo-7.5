import { describe, expect, it } from "vitest";
import { fixtureAssignmentsByCourse } from "./fixtures/canvas.ts";
import { detectAssignmentDiffs, diffAssignmentSnapshot, type CanvasAssignment } from "./index.ts";

function requireAssignment(
  assignments: readonly CanvasAssignment[] | undefined,
  index: number,
  label: string,
): CanvasAssignment {
  const item = assignments?.[index];
  if (!item) {
    throw Error(`Expected fixture assignment: ${label}`);
  }
  return item;
}

describe("assignment diff detector", () => {
  it("returns null when updated_at is unchanged", () => {
    const base = requireAssignment(fixtureAssignmentsByCourse[101], 0, "course 101 assignment 0");
    const clonedWithSameTimestamp: CanvasAssignment = {
      ...base,
      due_at: "2026-12-20T23:59:00Z",
      points_possible: 50,
      description: "<p>Mutated without timestamp update.</p>",
    };

    expect(diffAssignmentSnapshot(base, { ...base })).toBeNull();
    expect(diffAssignmentSnapshot(base, clonedWithSameTimestamp)).toBeNull();
  });

  it("detects due_at changes including null transitions", () => {
    const base = requireAssignment(fixtureAssignmentsByCourse[101], 0, "course 101 assignment 0");

    const movedDue = diffAssignmentSnapshot(
      base,
      {
        ...base,
        due_at: "2026-12-12T03:59:00Z",
        updated_at: "2026-11-26T10:00:00Z",
      },
      { detectedAt: "2026-11-26T10:05:00Z" },
    );

    expect(movedDue).not.toBeNull();
    expect(movedDue?.changes).toEqual([
      {
        field: "due_at",
        previousValue: "2026-12-05T03:59:00Z",
        currentValue: "2026-12-12T03:59:00Z",
      },
    ]);

    const clearedDue = diffAssignmentSnapshot(base, {
      ...base,
      due_at: null,
      updated_at: "2026-11-26T11:00:00Z",
    });
    expect(clearedDue?.changes).toEqual([
      {
        field: "due_at",
        previousValue: "2026-12-05T03:59:00Z",
        currentValue: null,
      },
    ]);

    const addedDue = diffAssignmentSnapshot(
      { ...base, due_at: null },
      {
        ...base,
        due_at: "2026-12-15T03:59:00Z",
        updated_at: "2026-11-26T12:00:00Z",
      },
    );
    expect(addedDue?.changes).toEqual([
      {
        field: "due_at",
        previousValue: null,
        currentValue: "2026-12-15T03:59:00Z",
      },
    ]);
  });

  it("detects points_possible changes including null transitions", () => {
    const base = requireAssignment(fixtureAssignmentsByCourse[101], 0, "course 101 assignment 0");

    const changedPoints = diffAssignmentSnapshot(base, {
      ...base,
      points_possible: 80,
      updated_at: "2026-11-26T10:00:00Z",
    });
    expect(changedPoints?.changes).toEqual([
      {
        field: "points_possible",
        previousValue: 100,
        currentValue: 80,
      },
    ]);

    const addedPoints = diffAssignmentSnapshot(
      { ...base, points_possible: null },
      {
        ...base,
        points_possible: 20,
        updated_at: "2026-11-26T10:30:00Z",
      },
    );
    expect(addedPoints?.changes).toEqual([
      {
        field: "points_possible",
        previousValue: null,
        currentValue: 20,
      },
    ]);

    const removedPoints = diffAssignmentSnapshot(base, {
      ...base,
      points_possible: null,
      updated_at: "2026-11-26T11:00:00Z",
    });
    expect(removedPoints?.changes).toEqual([
      {
        field: "points_possible",
        previousValue: 100,
        currentValue: null,
      },
    ]);
  });

  it("detects description changes including null transitions", () => {
    const base = requireAssignment(fixtureAssignmentsByCourse[101], 0, "course 101 assignment 0");

    const updatedHtml = diffAssignmentSnapshot(base, {
      ...base,
      description: "<p>Subir el documento SRS y anexar diagramas.</p>",
      updated_at: "2026-11-26T10:00:00Z",
    });
    expect(updatedHtml?.changes).toEqual([
      {
        field: "description",
        previousValue: "<p>Subir el documento SRS en formato PDF.</p>",
        currentValue: "<p>Subir el documento SRS y anexar diagramas.</p>",
      },
    ]);

    const addedDescription = diffAssignmentSnapshot(
      { ...base, description: null },
      {
        ...base,
        description: "<p>Instrucciones agregadas.</p>",
        updated_at: "2026-11-26T10:30:00Z",
      },
    );
    expect(addedDescription?.changes).toEqual([
      {
        field: "description",
        previousValue: null,
        currentValue: "<p>Instrucciones agregadas.</p>",
      },
    ]);

    const removedDescription = diffAssignmentSnapshot(base, {
      ...base,
      description: null,
      updated_at: "2026-11-26T11:00:00Z",
    });
    expect(removedDescription?.changes).toEqual([
      {
        field: "description",
        previousValue: "<p>Subir el documento SRS en formato PDF.</p>",
        currentValue: null,
      },
    ]);
  });

  it("combines multiple changed fields into a single AssignmentDiffRecord with metadata", () => {
    const base = requireAssignment(fixtureAssignmentsByCourse[101], 0, "course 101 assignment 0");
    const updated: CanvasAssignment = {
      ...base,
      due_at: "2026-12-09T03:59:00Z",
      points_possible: 80,
      description: "<p>Versión actualizada del SRS.</p>",
      updated_at: "2026-11-27T09:00:00Z",
    };

    const record = diffAssignmentSnapshot(base, updated, {
      detectedAt: "2026-11-27T09:05:00Z",
    });

    expect(record).not.toBeNull();
    expect(record?.id.length).toBeGreaterThan(0);
    expect(record?.courseId).toBe(101);
    expect(record?.assignmentId).toBe(9001);
    expect(record?.assignmentName).toBe("Entrega 1: Documento de Requisitos");
    expect(record?.updatedAt).toBe("2026-11-27T09:00:00Z");
    expect(record?.detectedAt).toBe("2026-11-27T09:05:00Z");
    expect(record?.changes).toEqual([
      {
        field: "due_at",
        previousValue: "2026-12-05T03:59:00Z",
        currentValue: "2026-12-09T03:59:00Z",
      },
      {
        field: "points_possible",
        previousValue: 100,
        currentValue: 80,
      },
      {
        field: "description",
        previousValue: "<p>Subir el documento SRS en formato PDF.</p>",
        currentValue: "<p>Versión actualizada del SRS.</p>",
      },
    ]);
  });

  it("returns null when updated_at changes only for non-tracked fields", () => {
    const base = requireAssignment(fixtureAssignmentsByCourse[101], 0, "course 101 assignment 0");
    const nonTrackedUpdate: CanvasAssignment = {
      ...base,
      name: "Entrega 1: Documento de Requisitos (Renombrado)",
      published: true,
      updated_at: "2026-11-27T12:00:00Z",
    };

    expect(diffAssignmentSnapshot(base, nonTrackedUpdate)).toBeNull();
  });

  it("compares collections safely across multiple courses with deterministic ids", () => {
    const first = requireAssignment(fixtureAssignmentsByCourse[101], 0, "course 101 assignment 0");
    const second = requireAssignment(fixtureAssignmentsByCourse[101], 1, "course 101 assignment 1");
    const third = requireAssignment(fixtureAssignmentsByCourse[102], 0, "course 102 assignment 0");

    const previous = [first, second];
    const current: CanvasAssignment[] = [
      {
        ...first,
        due_at: "2026-12-07T03:59:00Z",
        updated_at: "2026-11-27T14:00:00Z",
      },
      third,
    ];

    const firstRun = detectAssignmentDiffs(previous, current, {
      detectedAt: "2026-11-27T14:01:00Z",
    });
    const secondRun = detectAssignmentDiffs(previous, current, {
      detectedAt: "2026-11-27T14:02:00Z",
    });

    expect(firstRun).toHaveLength(1);
    expect(firstRun[0]?.assignmentId).toBe(9001);
    expect(firstRun[0]?.changes).toHaveLength(1);
    expect(firstRun[0]?.id).toBe(secondRun[0]?.id);
    expect(detectAssignmentDiffs([], current)).toEqual([]);
  });
});
