import type { CanvasAssignment } from "@modulo7/shared";
import type { StoredAssignmentState } from "../db/repositories.ts";

export interface AssignmentNotificationUpdate {
  assignmentId: number;
  courseId: number;
  courseName: string;
  assignmentName: string;
  changeKind: "created" | "updated";
  stateHash: string;
}

export interface DetectAssignmentUpdatesResult {
  updates: AssignmentNotificationUpdate[];
  nextStates: StoredAssignmentState[];
}

export interface AssignmentPushNotificationPayload {
  kind: "assignment_update";
  title: string;
  body: string;
  tag: string;
  url: string;
  data: Record<string, unknown>;
}

/**
 * Detects newly created or modified Canvas assignments across courses.
 */
export function detectAssignmentUpdates(
  userId: string,
  assignments: readonly CanvasAssignment[],
  previousStates: readonly StoredAssignmentState[],
  courseNameById: Readonly<Record<number, string>>,
  nowIso: string = Reflect.construct(Date, []).toISOString(),
): DetectAssignmentUpdatesResult {
  const previousByAssignmentId = new Map<number, StoredAssignmentState>();
  for (const state of previousStates) {
    previousByAssignmentId.set(state.assignmentId, state);
  }

  const nextByAssignmentId = new Map<number, StoredAssignmentState>(previousByAssignmentId);
  const updates: AssignmentNotificationUpdate[] = [];

  for (const assignment of assignments) {
    if (assignment.published === false) {
      continue;
    }

    const assignmentName = assignment.name || `Tarea ${assignment.id}`;
    const stateHash = [
      assignment.id,
      assignmentName,
      assignment.due_at ?? "null",
      assignment.points_possible ?? "null",
      assignment.updated_at ?? "null",
    ].join(":");

    nextByAssignmentId.set(assignment.id, {
      userId,
      assignmentId: assignment.id,
      courseId: assignment.course_id,
      name: assignmentName,
      dueAt: assignment.due_at ?? null,
      pointsPossible: assignment.points_possible ?? null,
      assignmentUpdatedAt: assignment.updated_at ?? null,
      stateHash,
      updatedAt: nowIso,
    });

    const prev = previousByAssignmentId.get(assignment.id);
    if (prev && prev.stateHash === stateHash) {
      continue;
    }

    const courseName = courseNameById[assignment.course_id] ?? `Curso ${assignment.course_id}`;
    updates.push({
      assignmentId: assignment.id,
      courseId: assignment.course_id,
      courseName,
      assignmentName,
      changeKind: prev ? "updated" : "created",
      stateHash,
    });
  }

  return {
    updates,
    nextStates: Array.from(nextByAssignmentId.values()),
  };
}

/**
 * Groups assignment updates per course (>= 2 updates -> single course summary).
 */
export function buildAssignmentPushMessages(
  updates: readonly AssignmentNotificationUpdate[],
): AssignmentPushNotificationPayload[] {
  if (updates.length === 0) {
    return [];
  }

  const byCourse = new Map<number, AssignmentNotificationUpdate[]>();
  for (const update of updates) {
    const existing = byCourse.get(update.courseId);
    if (existing) {
      existing.push(update);
    } else {
      byCourse.set(update.courseId, [update]);
    }
  }

  const payloads: AssignmentPushNotificationPayload[] = [];
  for (const [courseId, courseUpdates] of byCourse) {
    if (courseUpdates.length === 1) {
      const single = courseUpdates[0]!;
      const title =
        single.changeKind === "created"
          ? `Nueva tarea: ${single.courseName}`
          : `Tarea actualizada: ${single.courseName}`;
      payloads.push({
        kind: "assignment_update",
        title,
        body: single.assignmentName,
        tag: `assignment-${single.assignmentId}`,
        url: `/courses/${courseId}/assignments/${single.assignmentId}`,
        data: {
          courseId,
          assignmentId: single.assignmentId,
          changeKind: single.changeKind,
        },
      });
      continue;
    }

    const courseName = courseUpdates[0]!.courseName;
    const createdCount = courseUpdates.filter((item) => item.changeKind === "created").length;
    const updatedCount = courseUpdates.length - createdCount;
    const summaryParts: string[] = [];
    if (createdCount > 0) {
      summaryParts.push(createdCount === 1 ? "1 tarea nueva" : `${createdCount} tareas nuevas`);
    }
    if (updatedCount > 0) {
      summaryParts.push(updatedCount === 1 ? "1 actualizada" : `${updatedCount} actualizadas`);
    }

    payloads.push({
      kind: "assignment_update",
      title: `Tareas en ${courseName}`,
      body: summaryParts.join(" y "),
      tag: `assignments-course-${courseId}`,
      url: `/courses/${courseId}`,
      data: {
        courseId,
        assignmentIds: courseUpdates.map((item) => item.assignmentId),
        createdCount,
        updatedCount,
      },
    });
  }

  return payloads;
}
