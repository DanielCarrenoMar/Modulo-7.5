import type { CanvasAssignment } from "@modulo7/shared";
import { describe, expect, it } from "vitest";
import { buildAssignmentPushMessages, detectAssignmentUpdates } from "./assignmentMonitor.ts";

function makeAssignment(overrides: Partial<CanvasAssignment> = {}): CanvasAssignment {
  return {
    id: 101,
    course_id: 10,
    name: "Proyecto Final",
    description: null,
    due_at: "2026-12-20T23:59:00Z",
    points_possible: 20,
    html_url: "https://canvas.example/courses/10/assignments/101",
    updated_at: "2026-12-16T10:00:00Z",
    published: true,
    ...overrides,
  };
}

describe("assignmentMonitor", () => {
  it("detects newly created and updated assignments while skipping unpublished ones", () => {
    const initial = detectAssignmentUpdates(
      "user-1",
      [makeAssignment({ id: 1, name: "Tarea 1" }), makeAssignment({ id: 2, published: false })],
      [],
      { 10: "Cálculo II" },
      "2026-12-16T10:00:00Z",
    );

    expect(initial.updates).toHaveLength(1);
    expect(initial.updates[0]).toMatchObject({
      assignmentId: 1,
      courseId: 10,
      courseName: "Cálculo II",
      assignmentName: "Tarea 1",
      changeKind: "created",
    });
    expect(initial.nextStates).toHaveLength(1);

    const unchanged = detectAssignmentUpdates(
      "user-1",
      [makeAssignment({ id: 1, name: "Tarea 1" })],
      initial.nextStates,
      { 10: "Cálculo II" },
      "2026-12-16T10:05:00Z",
    );
    expect(unchanged.updates).toHaveLength(0);

    const changed = detectAssignmentUpdates(
      "user-1",
      [
        makeAssignment({
          id: 1,
          name: "Tarea 1",
          due_at: "2026-12-22T23:59:00Z",
          updated_at: "2026-12-16T11:00:00Z",
        }),
        makeAssignment({ id: 3, name: "Tarea 2" }),
      ],
      initial.nextStates,
      { 10: "Cálculo II" },
      "2026-12-16T11:05:00Z",
    );

    expect(changed.updates).toHaveLength(2);
    expect(changed.updates[0]?.changeKind).toBe("updated");
    expect(changed.updates[1]?.changeKind).toBe("created");
  });

  it("builds single and grouped push payloads per course", () => {
    const singlePayloads = buildAssignmentPushMessages([
      {
        assignmentId: 1,
        courseId: 10,
        courseName: "Cálculo II",
        assignmentName: "Parcial 1",
        changeKind: "created",
        stateHash: "h1",
      },
    ]);

    expect(singlePayloads).toEqual([
      {
        kind: "assignment_update",
        title: "Nueva tarea: Cálculo II",
        body: "Parcial 1",
        tag: "assignment-1",
        url: "/courses/10/assignments/1",
        data: {
          courseId: 10,
          assignmentId: 1,
          changeKind: "created",
        },
      },
    ]);

    const groupedPayloads = buildAssignmentPushMessages([
      {
        assignmentId: 1,
        courseId: 10,
        courseName: "Cálculo II",
        assignmentName: "Parcial 1",
        changeKind: "created",
        stateHash: "h1",
      },
      {
        assignmentId: 2,
        courseId: 10,
        courseName: "Cálculo II",
        assignmentName: "Parcial 2",
        changeKind: "updated",
        stateHash: "h2",
      },
    ]);

    expect(groupedPayloads).toEqual([
      {
        kind: "assignment_update",
        title: "Tareas en Cálculo II",
        body: "1 tarea nueva y 1 actualizada",
        tag: "assignments-course-10",
        url: "/courses/10",
        data: {
          courseId: 10,
          assignmentIds: [1, 2],
          createdCount: 1,
          updatedCount: 1,
        },
      },
    ]);
  });
});
