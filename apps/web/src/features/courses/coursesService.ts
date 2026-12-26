import type { CanvasCourse, CanvasUserColorsResponse } from "@modulo7/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getQueryClient } from "../../app/queryClient.ts";
import { createCanvasRepository } from "../../lib/canvas/canvasRepository.ts";
import {
  allCoursesQueryOptions,
  assignmentDiffsByAssignmentQueryOptions,
  canvasQueryKeys,
  courseAnnouncementsQueryOptions,
  courseAssignmentsQueryOptions,
  courseCachedFileIdsQueryOptions,
  courseConferencesQueryOptions,
  courseFrontPageQueryOptions,
  coursePageQueryOptions,
  courseTabsQueryOptions,
  revalidateQueriesAndWait,
} from "../../lib/canvas/queries.ts";
import { getNavigatorOnline } from "../../lib/platform/connectivity.ts";
import {
  buildDashboardPositionsMap,
  clearPendingDashboardPositions,
  saveDashboardPositions,
  saveFavoriteCourses,
  saveMetaValue,
  savePendingDashboardPositions,
  setCourseFavoriteStatus,
} from "../../lib/sync/db.ts";
import {
  getCourseColorsPreference,
  setCourseColorPreference,
  updateDevicePreferences,
} from "../../lib/ui/preferences/preferencesService.ts";
import { toast } from "../../lib/ui/toast/toastStore.ts";
import { getGraderSyncConfig } from "../../lib/external/grader/graderService.ts";
import { syncCurrentCoursesToGrader } from "../../lib/external/grader/graderSyncService.ts";

export interface ToggleFavoriteCourseVariables {
  course: CanvasCourse;
  nextFavorite: boolean;
}

export function useAllCourses(token: string) {
  return useQuery(allCoursesQueryOptions(token));
}

export function useToggleFavoriteCourseMutation(token: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ course, nextFavorite }: ToggleFavoriteCourseVariables) => {
      const client = createCanvasRepository(token);
      const updated = nextFavorite
        ? await client.addFavoriteCourse(course.id)
        : await client.removeFavoriteCourse(course.id);
      await setCourseFavoriteStatus(course, nextFavorite);
      if (nextFavorite && getGraderSyncConfig().syncCoursesEnabled) {
        void syncCurrentCoursesToGrader([course]).catch(() => {
          // Best-effort background sync to Grader.
        });
      }
      return updated;
    },
    onMutate: async ({ course, nextFavorite }) => {
      await queryClient.cancelQueries({ queryKey: canvasQueryKeys.favoriteCourses(token) });
      await queryClient.cancelQueries({ queryKey: canvasQueryKeys.allCourses(token) });

      const previousFavorites = queryClient.getQueryData<CanvasCourse[]>(
        canvasQueryKeys.favoriteCourses(token),
      );
      const previousAllCourses = queryClient.getQueryData<CanvasCourse[]>(
        canvasQueryKeys.allCourses(token),
      );

      queryClient.setQueryData<CanvasCourse[]>(
        canvasQueryKeys.favoriteCourses(token),
        (current = []) => {
          if (nextFavorite) {
            if (current.some((item) => item.id === course.id)) {
              return current;
            }
            return [...current, { ...course, is_favorite: true }];
          }
          return current.filter((item) => item.id !== course.id);
        },
      );

      queryClient.setQueryData<CanvasCourse[]>(canvasQueryKeys.allCourses(token), (current = []) =>
        current.map((item) =>
          item.id === course.id ? { ...item, is_favorite: nextFavorite } : item,
        ),
      );

      return { previousFavorites, previousAllCourses };
    },
    onError: (_error, _variables, context) => {
      if (context?.previousFavorites !== undefined) {
        queryClient.setQueryData(canvasQueryKeys.favoriteCourses(token), context.previousFavorites);
      }
      if (context?.previousAllCourses !== undefined) {
        queryClient.setQueryData(canvasQueryKeys.allCourses(token), context.previousAllCourses);
      }
      toast.error("No se pudo actualizar favoritos en Módulo 7. Intenta de nuevo.");
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: canvasQueryKeys.favoriteCourses(token) });
      void queryClient.invalidateQueries({ queryKey: canvasQueryKeys.favoriteAssignments(token) });
    },
  });
}

export interface UpdateCourseColorVariables {
  courseId: number;
  hexColor: string;
}

function normalizeCanvasHexColor(hexColor: string): string {
  const trimmed = hexColor.trim();
  const withHash = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
  // Canvas /users/self/colors expects 6-digit hex (#RRGGBB) without alpha.
  if (withHash.length === 9) {
    return withHash.slice(0, 7);
  }
  return withHash;
}

export function useUpdateCourseColorMutation(token: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ courseId, hexColor }: UpdateCourseColorVariables) => {
      const normalized = normalizeCanvasHexColor(hexColor);
      const response = await createCanvasRepository(token).updateCourseColor(courseId, normalized);
      const current = queryClient.getQueryData<CanvasUserColorsResponse>(
        canvasQueryKeys.userColors(token),
      );
      const nextColors: CanvasUserColorsResponse = {
        custom_colors: {
          ...(current?.custom_colors ?? {}),
          [`course_${courseId}`]: normalized,
        },
      };
      await saveMetaValue("userColors", nextColors);
      return response;
    },
    onMutate: async ({ courseId, hexColor }) => {
      const normalized = normalizeCanvasHexColor(hexColor);
      await queryClient.cancelQueries({ queryKey: canvasQueryKeys.userColors(token) });

      const previousColors = queryClient.getQueryData<CanvasUserColorsResponse>(
        canvasQueryKeys.userColors(token),
      );
      const previousLocalColors = getCourseColorsPreference();

      setCourseColorPreference(courseId, normalized);
      queryClient.setQueryData<CanvasUserColorsResponse>(
        canvasQueryKeys.userColors(token),
        (current) => ({
          custom_colors: {
            ...(current?.custom_colors ?? {}),
            [`course_${courseId}`]: normalized,
          },
        }),
      );

      return { previousColors, previousLocalColors };
    },
    onError: (_error, _variables, context) => {
      if (context?.previousColors !== undefined) {
        queryClient.setQueryData(canvasQueryKeys.userColors(token), context.previousColors);
      }
      if (context?.previousLocalColors !== undefined) {
        updateDevicePreferences({ courseColors: context.previousLocalColors });
      }
      toast.error("No se pudo actualizar el color de la materia. Intenta de nuevo.");
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: canvasQueryKeys.userColors(token) });
    },
  });
}

export function useReorderCoursesMutation(token: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (reorderedCourses: CanvasCourse[]) => {
      const positions = buildDashboardPositionsMap(reorderedCourses);
      if (!getNavigatorOnline()) {
        return { synced: false };
      }
      await createCanvasRepository(token).updateDashboardPositions(positions);
      await clearPendingDashboardPositions();
      return { synced: true };
    },
    onMutate: async (reorderedCourses) => {
      await queryClient.cancelQueries({ queryKey: canvasQueryKeys.favoriteCourses(token) });
      queryClient.setQueryData<CanvasCourse[]>(
        canvasQueryKeys.favoriteCourses(token),
        reorderedCourses,
      );
      const positions = buildDashboardPositionsMap(reorderedCourses);
      await Promise.all([
        saveDashboardPositions(positions),
        saveFavoriteCourses(reorderedCourses),
        savePendingDashboardPositions(positions),
      ]);
    },
  });
}

export function useCourseFrontPage(token: string, courseId: number) {
  return useQuery(courseFrontPageQueryOptions(token, courseId));
}

export function useCourseTabs(token: string, courseId: number, options?: { enabled?: boolean }) {
  return useQuery({
    ...courseTabsQueryOptions(token, courseId),
    ...(options?.enabled !== undefined ? { enabled: options.enabled } : {}),
  });
}

export function useCourseAssignments(
  token: string,
  courseId: number,
  options?: { enabled?: boolean },
) {
  return useQuery({
    ...courseAssignmentsQueryOptions(token, courseId),
    ...(options?.enabled !== undefined ? { enabled: options.enabled } : {}),
  });
}

export function useCourseAnnouncements(
  token: string,
  courseId: number,
  options?: { enabled?: boolean },
) {
  return useQuery({
    ...courseAnnouncementsQueryOptions(token, courseId),
    ...(options?.enabled !== undefined ? { enabled: options.enabled } : {}),
  });
}

export function useCourseCachedFileIds(courseId: number, options?: { enabled?: boolean }) {
  return useQuery({
    ...courseCachedFileIdsQueryOptions(courseId),
    ...(options?.enabled !== undefined ? { enabled: options.enabled } : {}),
  });
}

export function useCourseConferences(
  token: string,
  courseId: number,
  options?: { enabled?: boolean },
) {
  return useQuery({
    ...courseConferencesQueryOptions(token, courseId),
    ...(options?.enabled !== undefined ? { enabled: options.enabled } : {}),
  });
}

export function useCoursePage(token: string, courseId: number, pageUrl: string) {
  return useQuery(coursePageQueryOptions(token, courseId, pageUrl));
}

export function useAssignmentDiffs(
  courseId: number,
  assignmentId: number,
  options?: { enabled?: boolean },
) {
  return useQuery({
    ...assignmentDiffsByAssignmentQueryOptions(courseId, assignmentId),
    ...(options?.enabled !== undefined ? { enabled: options.enabled } : {}),
  });
}

export function invalidateFavoriteCourses(token: string): Promise<void> {
  return getQueryClient().invalidateQueries({
    queryKey: canvasQueryKeys.favoriteCourses(token),
  });
}

export function revalidateAllCourses(token: string): Promise<void> {
  return revalidateQueriesAndWait(getQueryClient(), [
    canvasQueryKeys.allCourses(token),
    canvasQueryKeys.favoriteCourses(token),
    canvasQueryKeys.userColors(token),
  ]);
}

export function revalidateFavoriteCoursesAndColors(token: string): Promise<void> {
  return revalidateQueriesAndWait(getQueryClient(), [
    canvasQueryKeys.favoriteCourses(token),
    canvasQueryKeys.userColors(token),
  ]);
}

export async function revalidateCourseDetail(token: string, courseId: number): Promise<void> {
  const queryClient = getQueryClient();
  await Promise.all([
    revalidateQueriesAndWait(queryClient, [
      canvasQueryKeys.course(token, courseId),
      canvasQueryKeys.courseFrontPage(token, courseId),
      canvasQueryKeys.courseTabs(token, courseId),
      canvasQueryKeys.courseAssignments(token, courseId),
      canvasQueryKeys.coursePeople(token, courseId),
      canvasQueryKeys.courseModules(token, courseId),
      canvasQueryKeys.courseFiles(token, courseId),
      canvasQueryKeys.courseAnnouncements(token, courseId),
      canvasQueryKeys.courseConferences(token, courseId),
    ]),
    queryClient.invalidateQueries({ queryKey: canvasQueryKeys.courseCachedFileIds(courseId) }),
  ]);
}

export function revalidateCoursePage(
  token: string,
  courseId: number,
  pageUrl: string,
): Promise<void> {
  return revalidateQueriesAndWait(getQueryClient(), [
    canvasQueryKeys.coursePage(token, courseId, pageUrl),
  ]);
}

export function invalidateCourseAssignments(token: string, courseId: number): Promise<void> {
  return getQueryClient().invalidateQueries({
    queryKey: courseAssignmentsQueryOptions(token, courseId).queryKey,
  });
}

export async function revalidateCourseAssignment(
  token: string,
  courseId: number,
  assignmentId: number,
): Promise<void> {
  const queryClient = getQueryClient();
  await revalidateQueriesAndWait(queryClient, [canvasQueryKeys.courseAssignments(token, courseId)]);
  await queryClient.invalidateQueries({
    queryKey: assignmentDiffsByAssignmentQueryOptions(courseId, assignmentId).queryKey,
  });
}
