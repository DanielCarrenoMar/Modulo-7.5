import { useQuery } from "@tanstack/react-query";
import { getQueryClient } from "../app/queryClient.ts";
import {
  canvasQueryKeys,
  courseCachedFileIdsQueryOptions,
  courseDetailQueryOptions,
  courseFilesQueryOptions,
  courseModulesQueryOptions,
  coursePeopleQueryOptions,
  favoriteAssignmentsQueryOptions,
  favoriteCoursesQueryOptions,
  userColorsQueryOptions,
} from "../lib/canvas/queries.ts";

export function useFavoriteCourses(token: string) {
  return useQuery(favoriteCoursesQueryOptions(token));
}

export function useUserColors(token: string) {
  return useQuery(userColorsQueryOptions(token));
}

export function useFavoriteAssignments(token: string) {
  return useQuery(favoriteAssignmentsQueryOptions(token));
}

export function useCourseDetail(
  token: string,
  courseId: number,
  options?: { enabled?: boolean },
) {
  return useQuery({
    ...courseDetailQueryOptions(token, courseId),
    ...(options?.enabled !== undefined ? { enabled: options.enabled } : {}),
  });
}

export function useCourseModules(
  token: string,
  courseId: number,
  options?: { enabled?: boolean },
) {
  return useQuery({
    ...courseModulesQueryOptions(token, courseId),
    ...(options?.enabled !== undefined ? { enabled: options.enabled } : {}),
  });
}

export function useCourseFiles(
  token: string,
  courseId: number,
  options?: { enabled?: boolean },
) {
  return useQuery({
    ...courseFilesQueryOptions(token, courseId),
    ...(options?.enabled !== undefined ? { enabled: options.enabled } : {}),
  });
}

export function useCoursePeople(
  token: string,
  courseId: number,
  options?: { enabled?: boolean },
) {
  return useQuery({
    ...coursePeopleQueryOptions(token, courseId),
    ...(options?.enabled !== undefined ? { enabled: options.enabled } : {}),
  });
}

export function fetchCourseFiles(token: string, courseId: number) {
  return getQueryClient().fetchQuery(courseFilesQueryOptions(token, courseId));
}

export function fetchCourseModules(token: string, courseId: number) {
  return getQueryClient().fetchQuery(courseModulesQueryOptions(token, courseId));
}

export function fetchCourseCachedFileIds(courseId: number) {
  return getQueryClient().fetchQuery(courseCachedFileIdsQueryOptions(courseId));
}

export function invalidateCourseCachedFileIds(courseId: number): Promise<void> {
  return getQueryClient().invalidateQueries({
    queryKey: canvasQueryKeys.courseCachedFileIds(courseId),
  });
}

export function invalidateCourseFiles(token: string, courseId: number): Promise<void> {
  return getQueryClient().invalidateQueries({
    queryKey: canvasQueryKeys.courseFiles(token, courseId),
  });
}
