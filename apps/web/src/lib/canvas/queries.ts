import {
  detectAssignmentDiffs,
  type AssignmentDiffRecord,
  type CanvasAnnouncement,
  type CanvasAssignment,
  type CanvasConference,
  type CanvasCourse,
  type CanvasCourseTab,
  type CanvasCourseUser,
  type CanvasFile,
  type CanvasModule,
  type CanvasPage,
  type CanvasUserColorsResponse,
  type CanvasUserProfile,
} from "@modulo7/shared";
import { queryOptions } from "@tanstack/react-query";
import { getNavigatorOnline, setLastSyncedAt } from "../pwa/connectivity.ts";
import {
  getAllStoredAssignmentDiffs,
  getCachedFileIdsForCourse,
  getMetaValue,
  getStorageUsageByCourse,
  getStoredAllCourses,
  getStoredAssignmentDiffsByAssignment,
  getStoredAssignmentsForCourses,
  getStoredCourse,
  getStoredCourseAnnouncements,
  getStoredCourseAssignments,
  getStoredCourseConferences,
  getStoredCourseFiles,
  getStoredCourseFrontPage,
  getStoredCourseModules,
  getStoredCoursePage,
  getStoredCoursePeople,
  getStoredCourseTabs,
  getStoredFavoriteCourses,
  saveAllCourses,
  saveAssignmentDiffs,
  saveCourseAnnouncements,
  saveCourseAssignments,
  saveCourseConferences,
  saveCourseDetail,
  saveCourseFiles,
  saveCourseFrontPage,
  saveCourseModules,
  saveCoursePage,
  saveCoursePeople,
  saveCourseTabs,
  saveFavoriteCourses,
  saveMetaValue,
  setCourseFilesForbidden,
  type CourseStorageUsage,
} from "../storage/db.ts";
import { getStoredOfflineSyncEnabled } from "../storage/preferences.ts";
import {
  collectLinkedFileIds,
  syncFavoriteCourseDetailsInBackground,
  syncFavoriteCoursesOffline,
} from "../sync/offlineSync.ts";
import { createCanvasClient } from "./client.ts";
import { isCanvasApiError } from "./errors.ts";

export interface FavoriteCoursesAssignmentsData {
  courses: CanvasCourse[];
  assignments: CanvasAssignment[];
  courseNameById: Record<number, string>;
  diffs: AssignmentDiffRecord[];
}

export interface CourseFilesData {
  files: CanvasFile[];
  forbidden: boolean;
}

export const canvasQueryKeys = {
  profile: (token: string) => ["canvas", token, "profile"] as const,
  userColors: (token: string) => ["canvas", token, "colors"] as const,
  favoriteCourses: (token: string) => ["canvas", token, "favorites"] as const,
  allCourses: (token: string) => ["canvas", token, "courses"] as const,
  course: (token: string, courseId: number) => ["canvas", token, "course", courseId] as const,
  courseFrontPage: (token: string, courseId: number) =>
    ["canvas", token, "course", courseId, "front-page"] as const,
  courseModules: (token: string, courseId: number) =>
    ["canvas", token, "course", courseId, "modules"] as const,
  courseFiles: (token: string, courseId: number) =>
    ["canvas", token, "course", courseId, "files"] as const,
  courseCachedFileIds: (courseId: number) => ["offline", "cached-files", courseId] as const,
  coursePage: (token: string, courseId: number, pageUrl: string) =>
    ["canvas", token, "course", courseId, "page", pageUrl] as const,
  courseAssignments: (token: string, courseId: number) =>
    ["canvas", token, "course", courseId, "assignments"] as const,
  courseAnnouncements: (token: string, courseId: number) =>
    ["canvas", token, "course", courseId, "announcements"] as const,
  courseTabs: (token: string, courseId: number) =>
    ["canvas", token, "course", courseId, "tabs"] as const,
  coursePeople: (token: string, courseId: number) =>
    ["canvas", token, "course", courseId, "people"] as const,
  courseConferences: (token: string, courseId: number) =>
    ["canvas", token, "course", courseId, "conferences"] as const,
  favoriteAssignments: (token: string) => ["canvas", token, "favorite-assignments"] as const,
  assignmentDiffs: () => ["offline", "assignment-diffs"] as const,
  assignmentDiffsByAssignment: (courseId: number, assignmentId: number) =>
    ["offline", "assignment-diffs", courseId, assignmentId] as const,
  storageUsage: () => ["offline", "storage-usage"] as const,
};

async function persistAssignmentsWithDiffs(
  courseId: number,
  currentAssignments: readonly CanvasAssignment[],
): Promise<void> {
  const previousAssignments = await getStoredCourseAssignments(courseId);
  if (previousAssignments.length > 0) {
    const diffs = detectAssignmentDiffs(previousAssignments, currentAssignments);
    if (diffs.length > 0) {
      await saveAssignmentDiffs(diffs);
    }
  }
  await saveCourseAssignments(courseId, currentAssignments);
}

export function profileQueryOptions(token: string) {
  return queryOptions({
    queryKey: canvasQueryKeys.profile(token),
    queryFn: async (): Promise<CanvasUserProfile> => {
      if (!getNavigatorOnline()) {
        const cached = await getMetaValue<CanvasUserProfile>("profile");
        if (cached) {
          return cached;
        }
      }
      try {
        const profile = await createCanvasClient(token).getProfile();
        await saveMetaValue("profile", profile);
        return profile;
      } catch (error) {
        const cached = await getMetaValue<CanvasUserProfile>("profile");
        if (cached) {
          return cached;
        }
        throw error;
      }
    },
  });
}

export function userColorsQueryOptions(token: string) {
  return queryOptions({
    queryKey: canvasQueryKeys.userColors(token),
    queryFn: async (): Promise<CanvasUserColorsResponse> => {
      const cached = await getMetaValue<CanvasUserColorsResponse>("userColors");
      if (cached) {
        return cached;
      }
      if (!getNavigatorOnline()) {
        return { custom_colors: {} };
      }
      const colors = await createCanvasClient(token).getUserColors();
      await saveMetaValue("userColors", colors);
      return colors;
    },
  });
}

export function favoriteCoursesQueryOptions(token: string) {
  return queryOptions({
    queryKey: canvasQueryKeys.favoriteCourses(token),
    queryFn: async (): Promise<CanvasCourse[]> => {
      const cached = await getStoredFavoriteCourses();
      if (cached.length > 0) {
        return cached;
      }
      if (!getNavigatorOnline()) {
        return cached;
      }
      if (import.meta.env.MODE === "test" && getStoredOfflineSyncEnabled()) {
        return syncFavoriteCoursesOffline(token);
      }
      const courses = await createCanvasClient(token).getFavoriteCourses();
      await saveFavoriteCourses(courses);
      if (getStoredOfflineSyncEnabled()) {
        void syncFavoriteCourseDetailsInBackground(token, courses);
      }
      return courses;
    },
  });
}

export function allCoursesQueryOptions(token: string) {
  return queryOptions({
    queryKey: canvasQueryKeys.allCourses(token),
    queryFn: async (): Promise<CanvasCourse[]> => {
      if (!getNavigatorOnline()) {
        return getStoredAllCourses();
      }
      try {
        const courses = await createCanvasClient(token).getAllCourses();
        await saveAllCourses(courses);
        return courses;
      } catch (error) {
        const cached = await getStoredAllCourses();
        if (cached.length > 0) {
          return cached;
        }
        throw error;
      }
    },
  });
}

export function courseDetailQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.course(token, courseId),
    queryFn: async (): Promise<CanvasCourse> => {
      if (!getNavigatorOnline()) {
        const cached = await getStoredCourse(courseId);
        if (cached) {
          return cached;
        }
      }
      try {
        const course = await createCanvasClient(token).getCourse(courseId);
        await saveCourseDetail(course);
        return course;
      } catch (error) {
        const cached = await getStoredCourse(courseId);
        if (cached) {
          return cached;
        }
        throw error;
      }
    },
  });
}

export function courseFrontPageQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseFrontPage(token, courseId),
    queryFn: async (): Promise<CanvasPage | null> => {
      if (!getNavigatorOnline()) {
        const cached = await getStoredCourseFrontPage(courseId);
        if (cached.found) {
          return cached.page;
        }
        return null;
      }
      try {
        const page = await createCanvasClient(token).getCourseFrontPage(courseId);
        await saveCourseFrontPage(courseId, page);
        return page;
      } catch (error) {
        const cached = await getStoredCourseFrontPage(courseId);
        if (cached.found) {
          return cached.page;
        }
        throw error;
      }
    },
  });
}

export function courseModulesQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseModules(token, courseId),
    queryFn: async (): Promise<CanvasModule[]> => {
      if (!getNavigatorOnline()) {
        return getStoredCourseModules(courseId);
      }
      try {
        const modules = await createCanvasClient(token).getCourseModules(courseId);
        await saveCourseModules(courseId, modules);
        return modules;
      } catch (error) {
        const cached = await getStoredCourseModules(courseId);
        if (cached.length > 0) {
          return cached;
        }
        throw error;
      }
    },
  });
}

export function courseFilesQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseFiles(token, courseId),
    queryFn: async (): Promise<CourseFilesData> => {
      if (!getNavigatorOnline()) {
        const [course, files] = await Promise.all([
          getStoredCourse(courseId),
          getStoredCourseFiles(courseId),
        ]);
        return {
          files,
          forbidden: Boolean(course?.filesAccessForbidden),
        };
      }
      try {
        const files = await createCanvasClient(token).getCourseFiles(courseId);
        const modules = await getStoredCourseModules(courseId);
        const linkedIds = collectLinkedFileIds(modules);
        await setCourseFilesForbidden(courseId, false);
        await saveCourseFiles(courseId, files, linkedIds);
        return { files, forbidden: false };
      } catch (error) {
        if (isCanvasApiError(error) && error.status === 403) {
          await setCourseFilesForbidden(courseId, true);
          return { files: [], forbidden: true };
        }
        const [course, cachedFiles] = await Promise.all([
          getStoredCourse(courseId),
          getStoredCourseFiles(courseId),
        ]);
        if (cachedFiles.length > 0 || course?.filesAccessForbidden) {
          return {
            files: cachedFiles,
            forbidden: Boolean(course?.filesAccessForbidden),
          };
        }
        throw error;
      }
    },
  });
}

export function courseCachedFileIdsQueryOptions(courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseCachedFileIds(courseId),
    queryFn: (): Promise<number[]> => getCachedFileIdsForCourse(courseId),
  });
}

export function coursePageQueryOptions(token: string, courseId: number, pageUrl: string) {
  return queryOptions({
    queryKey: canvasQueryKeys.coursePage(token, courseId, pageUrl),
    queryFn: async (): Promise<CanvasPage> => {
      if (!getNavigatorOnline()) {
        const cached = await getStoredCoursePage(courseId, pageUrl);
        if (cached) {
          return cached;
        }
      }
      try {
        const page = await createCanvasClient(token).getCoursePage(courseId, pageUrl);
        await saveCoursePage(courseId, page);
        return page;
      } catch (error) {
        const cached = await getStoredCoursePage(courseId, pageUrl);
        if (cached) {
          return cached;
        }
        throw error;
      }
    },
  });
}

export function courseAssignmentsQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseAssignments(token, courseId),
    queryFn: async (): Promise<CanvasAssignment[]> => {
      if (!getNavigatorOnline()) {
        return getStoredCourseAssignments(courseId);
      }
      try {
        const assignments = await createCanvasClient(token).getCourseAssignments(courseId);
        await persistAssignmentsWithDiffs(courseId, assignments);
        return assignments;
      } catch (error) {
        const cached = await getStoredCourseAssignments(courseId);
        if (cached.length > 0) {
          return cached;
        }
        throw error;
      }
    },
  });
}

export function courseAnnouncementsQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseAnnouncements(token, courseId),
    queryFn: async (): Promise<CanvasAnnouncement[]> => {
      if (!getNavigatorOnline()) {
        return getStoredCourseAnnouncements(courseId);
      }
      try {
        const announcements = await createCanvasClient(token).getCourseAnnouncements(courseId);
        await saveCourseAnnouncements(courseId, announcements);
        return announcements;
      } catch (error) {
        const cached = await getStoredCourseAnnouncements(courseId);
        if (cached.length > 0) {
          return cached;
        }
        throw error;
      }
    },
  });
}

export function courseTabsQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseTabs(token, courseId),
    queryFn: async (): Promise<CanvasCourseTab[]> => {
      if (!getNavigatorOnline()) {
        const cached = await getStoredCourseTabs(courseId);
        return cached ?? [];
      }
      try {
        const tabs = await createCanvasClient(token).getCourseTabs(courseId);
        await saveCourseTabs(courseId, tabs);
        return tabs;
      } catch (error) {
        const cached = await getStoredCourseTabs(courseId);
        if (cached) {
          return cached;
        }
        throw error;
      }
    },
  });
}

export function coursePeopleQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.coursePeople(token, courseId),
    queryFn: async (): Promise<CanvasCourseUser[]> => {
      if (!getNavigatorOnline()) {
        return getStoredCoursePeople(courseId);
      }
      try {
        const people = await createCanvasClient(token).getCoursePeople(courseId);
        await saveCoursePeople(courseId, people);
        return people;
      } catch (error) {
        if (isCanvasApiError(error) && error.status === 403) {
          throw error;
        }
        const cached = await getStoredCoursePeople(courseId);
        if (cached.length > 0) {
          return cached;
        }
        throw error;
      }
    },
  });
}

export function courseConferencesQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseConferences(token, courseId),
    queryFn: async (): Promise<CanvasConference[]> => {
      if (!getNavigatorOnline()) {
        return getStoredCourseConferences(courseId);
      }
      try {
        const conferences = await createCanvasClient(token).getCourseConferences(courseId);
        await saveCourseConferences(courseId, conferences);
        return conferences;
      } catch (error) {
        const cached = await getStoredCourseConferences(courseId);
        if (cached.length > 0) {
          return cached;
        }
        throw error;
      }
    },
  });
}

export function favoriteAssignmentsQueryOptions(token: string) {
  return queryOptions({
    queryKey: canvasQueryKeys.favoriteAssignments(token),
    queryFn: async (): Promise<FavoriteCoursesAssignmentsData> => {
      if (!getNavigatorOnline()) {
        const courses = await getStoredFavoriteCourses();
        const [assignments, diffs] = await Promise.all([
          getStoredAssignmentsForCourses(courses.map((c) => c.id)),
          getAllStoredAssignmentDiffs(),
        ]);
        const courseNameById = Object.fromEntries(
          courses.map((course) => [course.id, course.name]),
        );
        return { courses, assignments, courseNameById, diffs };
      }
      try {
        const client = createCanvasClient(token);
        const courses = await client.getFavoriteCourses();
        await saveFavoriteCourses(courses);
        const assignmentsByCourse = await Promise.all(
          courses.map(async (course) => {
            const list = await client.getCourseAssignments(course.id);
            await persistAssignmentsWithDiffs(course.id, list);
            return list;
          }),
        );
        setLastSyncedAt();
        const diffs = await getAllStoredAssignmentDiffs();
        const courseNameById = Object.fromEntries(
          courses.map((course) => [course.id, course.name]),
        );
        return {
          courses,
          assignments: assignmentsByCourse.flat(),
          courseNameById,
          diffs,
        };
      } catch (error) {
        const courses = await getStoredFavoriteCourses();
        if (courses.length > 0) {
          const [assignments, diffs] = await Promise.all([
            getStoredAssignmentsForCourses(courses.map((c) => c.id)),
            getAllStoredAssignmentDiffs(),
          ]);
          const courseNameById = Object.fromEntries(
            courses.map((course) => [course.id, course.name]),
          );
          return { courses, assignments, courseNameById, diffs };
        }
        throw error;
      }
    },
  });
}

export function assignmentDiffsQueryOptions() {
  return queryOptions({
    queryKey: canvasQueryKeys.assignmentDiffs(),
    queryFn: (): Promise<AssignmentDiffRecord[]> => getAllStoredAssignmentDiffs(),
  });
}

export function assignmentDiffsByAssignmentQueryOptions(courseId: number, assignmentId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.assignmentDiffsByAssignment(courseId, assignmentId),
    queryFn: (): Promise<AssignmentDiffRecord[]> =>
      getStoredAssignmentDiffsByAssignment(courseId, assignmentId),
  });
}

export function storageUsageQueryOptions() {
  return queryOptions({
    queryKey: canvasQueryKeys.storageUsage(),
    queryFn: (): Promise<CourseStorageUsage[]> => getStorageUsageByCourse(),
  });
}
