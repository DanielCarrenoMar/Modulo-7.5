import type { CanvasAssignment } from "./types/canvas.ts";
import type { AssignmentDiffRecord, AssignmentFieldDiff } from "./types/domain.ts";

export interface DetectAssignmentDiffsOptions {
  detectedAt?: string;
}

function nowIsoString(): string {
  return (Reflect.construct(Date, []) as Date).toISOString();
}

export function diffAssignmentSnapshot(
  previous: CanvasAssignment,
  current: CanvasAssignment,
  options?: DetectAssignmentDiffsOptions,
): AssignmentDiffRecord | null {
  if (previous.updated_at === current.updated_at) {
    return null;
  }

  const changes: AssignmentFieldDiff[] = [];

  const previousDueAt = previous.due_at ?? null;
  const currentDueAt = current.due_at ?? null;
  if (previousDueAt !== currentDueAt) {
    changes.push({
      field: "due_at",
      previousValue: previousDueAt,
      currentValue: currentDueAt,
    });
  }

  const previousPoints = previous.points_possible ?? null;
  const currentPoints = current.points_possible ?? null;
  if (previousPoints !== currentPoints) {
    changes.push({
      field: "points_possible",
      previousValue: previousPoints,
      currentValue: currentPoints,
    });
  }

  const previousDescription = previous.description ?? null;
  const currentDescription = current.description ?? null;
  if (previousDescription !== currentDescription) {
    changes.push({
      field: "description",
      previousValue: previousDescription,
      currentValue: currentDescription,
    });
  }

  if (changes.length === 0) {
    return null;
  }

  return {
    id: `${current.course_id}:${current.id}:${current.updated_at}`,
    courseId: current.course_id,
    assignmentId: current.id,
    assignmentName: current.name,
    detectedAt: options?.detectedAt ?? nowIsoString(),
    updatedAt: current.updated_at,
    changes,
  };
}

export function detectAssignmentDiffs(
  previousAssignments: readonly CanvasAssignment[],
  currentAssignments: readonly CanvasAssignment[],
  options?: DetectAssignmentDiffsOptions,
): AssignmentDiffRecord[] {
  if (previousAssignments.length === 0 || currentAssignments.length === 0) {
    return [];
  }

  const previousByKey: Record<string, CanvasAssignment> = {};
  for (const assignment of previousAssignments) {
    previousByKey[`${assignment.course_id}:${assignment.id}`] = assignment;
  }

  const diffs: AssignmentDiffRecord[] = [];
  for (const current of currentAssignments) {
    const previous = previousByKey[`${current.course_id}:${current.id}`];
    if (!previous) {
      continue;
    }
    const diff = diffAssignmentSnapshot(previous, current, options);
    if (diff) {
      diffs.push(diff);
    }
  }

  return diffs;
}
