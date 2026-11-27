import type { CanvasAssignment } from "./types/canvas.ts";
import type { AssignmentDiffRecord } from "./types/domain.ts";

export interface DetectAssignmentDiffsOptions {
  detectedAt?: string;
}

export function diffAssignmentSnapshot(
  _previous: CanvasAssignment,
  _current: CanvasAssignment,
  _options?: DetectAssignmentDiffsOptions,
): AssignmentDiffRecord | null {
  throw Error("Not implemented");
}

export function detectAssignmentDiffs(
  _previousAssignments: readonly CanvasAssignment[],
  _currentAssignments: readonly CanvasAssignment[],
  _options?: DetectAssignmentDiffsOptions,
): AssignmentDiffRecord[] {
  throw Error("Not implemented");
}
