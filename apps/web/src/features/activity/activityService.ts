import { useQuery } from "@tanstack/react-query";
import { createCanvasRepository } from "../../repository/canvasRepository.ts";
import {
  getAllStoredAssignmentDiffs,
  getStoredAssignmentsForCourses,
  getStoredFavoriteCourses,
} from "../../lib/storage/db.ts";
import { localActivityRepository } from "../../lib/activity/repository/localActivityRepository.ts";
import { remoteActivityRepository } from "../../lib/activity/repository/remoteActivityRepository.ts";

export async function markActivityAsSeen(
  isoTimestamp: string,
  token: string,
  options?: { syncRemote?: boolean },
): Promise<void> {
  await localActivityRepository.saveLastSeenActivityAt(isoTimestamp);
  if (options?.syncRemote && token) {
    await remoteActivityRepository.saveLastSeenActivityAt(isoTimestamp).catch(() => {});
  }
}

export function useActivityUnreadCheck(token: string) {
  return useQuery({
    queryKey: ["activity", "unread-check", token],
    enabled: Boolean(token),
    queryFn: async () => {
      const storedCourses = await getStoredFavoriteCourses();
      const diffs = await getAllStoredAssignmentDiffs();
      if (storedCourses.length > 0) {
        const storedAssignments = await getStoredAssignmentsForCourses(
          storedCourses.map((course) => course.id),
        );
        if (storedAssignments.length > 0) {
          return { assignments: storedAssignments, diffs };
        }
      }
      const client = createCanvasRepository(token);
      const courses = await client.getFavoriteCourses();
      const assignmentLists = await Promise.all(
        courses.map((course) => client.getCourseAssignments(course.id)),
      );
      return { assignments: assignmentLists.flat(), diffs };
    },
  });
}
