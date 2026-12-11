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
import { queryOptions, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { getNavigatorOnline, setLastSyncedAt } from "../pwa/connectivity.ts";
import {
  getAllStoredAssignmentDiffs,
  getCachedFileIdsForCourse,
  getMetaValue,
  getOfflineStorageUsage,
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
  onDatabaseReset,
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
  type OfflineStorageUsage,
} from "../storage/db.ts";
import { fetchOrderedFavoriteCourses } from "../sync/courseSync.ts";
import { collectLinkedFileIds, resolveFreshFileMetadata } from "../sync/fileSync.ts";
import {
  syncFavoriteCourseDetailsInBackground,
  syncFavoriteCoursesOffline,
} from "../sync/offlineSync.ts";
import { canRunOfflineSync } from "../sync/syncState.ts";
import { createCanvasRepository } from "../../repository/canvasRepository.ts";
import { isCanvasApiError } from "./errors.ts";
import { runWithConcurrency } from "./requestScheduler.ts";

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

const LOCAL_ONLY_COMPARISON_KEYS = new Set([
  "isFavorite",
  "filesAccessForbidden",
  "lastSyncedAt",
  "linkedInModule",
  "cachedOffline",
  "key",
  "courseId",
  "favoriteOrder",
  "allCoursesOrder",
]);

let inFlightRevalidations = new WeakMap<QueryClient, Record<string, Promise<void>>>();
let revalidationEpoch = 0;

export function cancelInFlightRevalidations(): void {
  inFlightRevalidations = new WeakMap<QueryClient, Record<string, Promise<void>>>();
  revalidationEpoch += 1;
}

/**
 * Invalidates the given queries so cache-first queries trigger background network
 * revalidation, and awaits any resulting in-flight revalidation tasks.
 */
export async function revalidateQueriesAndWait(
  client: QueryClient,
  queryKeys: readonly QueryKey[],
): Promise<void> {
  await Promise.all(queryKeys.map((queryKey) => client.invalidateQueries({ queryKey })));
  const clientRevalidations = getClientRevalidationMap(client);
  const pendingTasks = queryKeys
    .map((queryKey) => clientRevalidations[JSON.stringify(queryKey)])
    .filter((task): task is Promise<void> => Boolean(task));
  if (pendingTasks.length > 0) {
    await Promise.allSettled(pendingTasks);
  }
}

onDatabaseReset(() => {
  cancelInFlightRevalidations();
});

function getClientRevalidationMap(client: QueryClient): Record<string, Promise<void>> {
  let map = inFlightRevalidations.get(client);
  if (!map) {
    map = {};
    inFlightRevalidations.set(client, map);
  }
  return map;
}

function normalizeForComparison(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeForComparison(item));
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([key, val]) => !LOCAL_ONLY_COMPARISON_KEYS.has(key) && val !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    const normalized: Record<string, unknown> = {};
    for (const [key, val] of entries) {
      normalized[key] = normalizeForComparison(val);
    }
    return normalized;
  }
  return value;
}

function areQueryValuesEqual(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(normalizeForComparison(a)) === JSON.stringify(normalizeForComparison(b));
  } catch {
    return false;
  }
}

interface CacheFirstQueryConfig<T> {
  client: QueryClient;
  queryKey: QueryKey;
  readCached: () => Promise<{ hit: true; data: T } | { hit: false; fallback?: T }>;
  fetchAndPersist: (context: { isStale: () => boolean }) => Promise<T>;
  onRevalidated?: (fresh: T, changed: boolean) => void | Promise<void>;
  onNetworkError?: (error: unknown) => Promise<{ handled: true; data: T } | { handled: false }>;
}

async function runCacheFirstQuery<T>(config: CacheFirstQueryConfig<T>): Promise<T> {
  const currentEpoch = revalidationEpoch;
  const isStale = () => currentEpoch !== revalidationEpoch;
  const cachedResult = await config.readCached();

  if (!getNavigatorOnline()) {
    if (cachedResult.hit) {
      return cachedResult.data;
    }
    if ("fallback" in cachedResult && cachedResult.fallback !== undefined) {
      return cachedResult.fallback;
    }
  }

  if (cachedResult.hit) {
    const cachedData = cachedResult.data;
    const revalidationKey = JSON.stringify(config.queryKey);
    const clientRevalidations = getClientRevalidationMap(config.client);

    if (!clientRevalidations[revalidationKey]) {
      const task = (async () => {
        try {
          const fresh = await config.fetchAndPersist({ isStale });
          if (isStale()) {
            return;
          }
          const changed = !areQueryValuesEqual(cachedData, fresh);
          if (changed) {
            config.client.setQueryData(config.queryKey, fresh);
          }
          await config.onRevalidated?.(fresh, changed);
        } catch (error) {
          if (currentEpoch !== revalidationEpoch) {
            return;
          }
          if (config.onNetworkError) {
            const handled = await config.onNetworkError(error);
            if (handled.handled && !areQueryValuesEqual(cachedData, handled.data)) {
              config.client.setQueryData(config.queryKey, handled.data);
            }
          }
        }
      })().finally(() => {
        if (clientRevalidations[revalidationKey] === task) {
          delete clientRevalidations[revalidationKey];
        }
      });

      clientRevalidations[revalidationKey] = task;
    }

    return cachedData;
  }

  try {
    return await config.fetchAndPersist({ isStale: () => false });
  } catch (error) {
    if (config.onNetworkError) {
      const handled = await config.onNetworkError(error);
      if (handled.handled) {
        return handled.data;
      }
    }
    const fallbackCached = await config.readCached();
    if (fallbackCached.hit) {
      return fallbackCached.data;
    }
    throw error;
  }
}

async function persistAssignmentsWithDiffs(
  courseId: number,
  currentAssignments: readonly CanvasAssignment[],
  isStale?: () => boolean,
): Promise<boolean> {
  if (isStale?.()) {
    return false;
  }
  const previousAssignments = await getStoredCourseAssignments(courseId);
  if (isStale?.()) {
    return false;
  }
  let hasNewDiffs = false;
  if (previousAssignments.length > 0) {
    const diffs = detectAssignmentDiffs(previousAssignments, currentAssignments);
    if (diffs.length > 0) {
      await saveAssignmentDiffs(diffs);
      hasNewDiffs = true;
    }
  }
  if (isStale?.()) {
    return hasNewDiffs;
  }
  await saveCourseAssignments(courseId, currentAssignments);
  return hasNewDiffs;
}

export function profileQueryOptions(token: string) {
  return queryOptions({
    queryKey: canvasQueryKeys.profile(token),
    queryFn: ({ client, queryKey }): Promise<CanvasUserProfile> =>
      runCacheFirstQuery<CanvasUserProfile>({
        client,
        queryKey,
        readCached: async () => {
          const cached = await getMetaValue<CanvasUserProfile>("profile");
          return cached ? { hit: true, data: cached } : { hit: false };
        },
        fetchAndPersist: async () => {
          const profile = await createCanvasRepository(token).getProfile();
          await saveMetaValue("profile", profile);
          return profile;
        },
      }),
  });
}

export function userColorsQueryOptions(token: string) {
  return queryOptions({
    queryKey: canvasQueryKeys.userColors(token),
    queryFn: ({ client, queryKey }): Promise<CanvasUserColorsResponse> =>
      runCacheFirstQuery({
        client,
        queryKey,
        readCached: async () => {
          const cached = await getMetaValue<CanvasUserColorsResponse>("userColors");
          return cached
            ? { hit: true, data: cached }
            : { hit: false, fallback: { custom_colors: {} } };
        },
        fetchAndPersist: async () => {
          const colors = await createCanvasRepository(token).getUserColors();
          await saveMetaValue("userColors", colors);
          return colors;
        },
      }),
  });
}

export function favoriteCoursesQueryOptions(token: string) {
  return queryOptions({
    queryKey: canvasQueryKeys.favoriteCourses(token),
    queryFn: ({ client, queryKey }): Promise<CanvasCourse[]> =>
      runCacheFirstQuery({
        client,
        queryKey,
        readCached: async () => {
          const cached = await getStoredFavoriteCourses();
          return cached.length > 0 ? { hit: true, data: cached } : { hit: false, fallback: [] };
        },
        fetchAndPersist: async ({ isStale }) => {
          const existingCached = await getStoredFavoriteCourses();
          if (isStale()) {
            return existingCached;
          }
          if (
            existingCached.length === 0 &&
            import.meta.env.MODE === "test" &&
            canRunOfflineSync("auto")
          ) {
            return syncFavoriteCoursesOffline(token, { trigger: "auto" });
          }
          const courses = await fetchOrderedFavoriteCourses(token);
          if (isStale()) {
            return courses;
          }
          await saveFavoriteCourses(courses);
          if (!isStale() && canRunOfflineSync("auto")) {
            void syncFavoriteCourseDetailsInBackground(token, courses, { trigger: "auto" });
          }
          return courses;
        },
      }),
  });
}

export function allCoursesQueryOptions(token: string) {
  return queryOptions({
    queryKey: canvasQueryKeys.allCourses(token),
    queryFn: ({ client, queryKey }): Promise<CanvasCourse[]> =>
      runCacheFirstQuery({
        client,
        queryKey,
        readCached: async () => {
          const cached = await getStoredAllCourses();
          return cached.length > 0 ? { hit: true, data: cached } : { hit: false, fallback: [] };
        },
        fetchAndPersist: async ({ isStale }) => {
          const courses = await createCanvasRepository(token).getAllCourses();
          if (!isStale()) {
            await saveAllCourses(courses);
          }
          return courses;
        },
      }),
  });
}

export function courseDetailQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.course(token, courseId),
    queryFn: ({ client, queryKey }): Promise<CanvasCourse> =>
      runCacheFirstQuery<CanvasCourse>({
        client,
        queryKey,
        readCached: async () => {
          const cached = await getStoredCourse(courseId);
          return cached ? { hit: true, data: cached } : { hit: false };
        },
        fetchAndPersist: async ({ isStale }) => {
          const course = await createCanvasRepository(token).getCourse(courseId);
          if (!isStale()) {
            await saveCourseDetail(course);
          }
          return course;
        },
      }),
  });
}

export function courseFrontPageQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseFrontPage(token, courseId),
    queryFn: ({ client, queryKey }): Promise<CanvasPage | null> =>
      runCacheFirstQuery({
        client,
        queryKey,
        readCached: async () => {
          const cached = await getStoredCourseFrontPage(courseId);
          return cached.found ? { hit: true, data: cached.page } : { hit: false, fallback: null };
        },
        fetchAndPersist: async () => {
          const page = await createCanvasRepository(token).getCourseFrontPage(courseId);
          await saveCourseFrontPage(courseId, page);
          return page;
        },
      }),
  });
}

export function courseModulesQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseModules(token, courseId),
    queryFn: ({ client, queryKey }): Promise<CanvasModule[]> =>
      runCacheFirstQuery({
        client,
        queryKey,
        readCached: async () => {
          const cached = await getStoredCourseModules(courseId);
          return cached.length > 0 ? { hit: true, data: cached } : { hit: false, fallback: [] };
        },
        fetchAndPersist: async () => {
          const modules = await createCanvasRepository(token).getCourseModules(courseId);
          await saveCourseModules(courseId, modules);
          return modules;
        },
      }),
  });
}

async function resolveLinkedCourseFilesOnForbidden(
  token: string,
  courseId: number,
): Promise<CanvasFile[]> {
  const [storedFiles, storedModules] = await Promise.all([
    getStoredCourseFiles(courseId),
    getStoredCourseModules(courseId),
  ]);

  let modules: readonly CanvasModule[] = storedModules;
  if (modules.length === 0) {
    try {
      modules = await createCanvasRepository(token).getCourseModules(courseId);
    } catch {
      modules = [];
    }
  }

  const linkedIds = collectLinkedFileIds(modules);
  const linkedFileIdList = Object.keys(linkedIds).map(Number);
  if (linkedFileIdList.length === 0) {
    return storedFiles;
  }

  const resolved = await runWithConcurrency(linkedFileIdList, 2, (fileId) =>
    resolveFreshFileMetadata(token, courseId, fileId, "high"),
  );

  const byId = new Map<number, CanvasFile>();
  for (const file of storedFiles) {
    if (linkedIds[file.id]) {
      byId.set(file.id, file);
    }
  }
  for (const file of resolved) {
    if (file !== null) {
      byId.set(file.id, file);
    }
  }

  const linkedFiles = [...byId.values()];
  if (linkedFiles.length > 0) {
    await saveCourseFiles(courseId, linkedFiles, linkedIds);
  }
  return linkedFiles;
}

export function courseFilesQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseFiles(token, courseId),
    queryFn: ({ client, queryKey }): Promise<CourseFilesData> =>
      runCacheFirstQuery<CourseFilesData>({
        client,
        queryKey,
        readCached: async () => {
          const [course, files] = await Promise.all([
            getStoredCourse(courseId),
            getStoredCourseFiles(courseId),
          ]);
          const forbidden = Boolean(course?.filesAccessForbidden);
          if (files.length > 0 || forbidden) {
            return { hit: true, data: { files, forbidden } };
          }
          return { hit: false, fallback: { files: [], forbidden: false } };
        },
        fetchAndPersist: async () => {
          const files = await createCanvasRepository(token).getCourseFiles(courseId);
          const modules = await getStoredCourseModules(courseId);
          const linkedIds = collectLinkedFileIds(modules);
          await setCourseFilesForbidden(courseId, false);
          await saveCourseFiles(courseId, files, linkedIds);
          return { files, forbidden: false };
        },
        onNetworkError: async (error) => {
          if (isCanvasApiError(error) && error.status === 403) {
            await setCourseFilesForbidden(courseId, true);
            const linkedFiles = await resolveLinkedCourseFilesOnForbidden(token, courseId);
            return { handled: true, data: { files: linkedFiles, forbidden: true } };
          }
          return { handled: false };
        },
      }),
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
    queryFn: ({ client, queryKey }): Promise<CanvasPage> =>
      runCacheFirstQuery<CanvasPage>({
        client,
        queryKey,
        readCached: async () => {
          const cached = await getStoredCoursePage(courseId, pageUrl);
          return cached ? { hit: true, data: cached } : { hit: false };
        },
        fetchAndPersist: async () => {
          const page = await createCanvasRepository(token).getCoursePage(courseId, pageUrl);
          await saveCoursePage(courseId, page);
          return page;
        },
      }),
  });
}

export function courseAssignmentsQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseAssignments(token, courseId),
    queryFn: ({ client, queryKey }): Promise<CanvasAssignment[]> => {
      let detectedDiffs = false;
      return runCacheFirstQuery({
        client,
        queryKey,
        readCached: async () => {
          const cached = await getStoredCourseAssignments(courseId);
          return cached.length > 0 ? { hit: true, data: cached } : { hit: false, fallback: [] };
        },
        fetchAndPersist: async () => {
          const assignments = await createCanvasRepository(token).getCourseAssignments(courseId);
          detectedDiffs = await persistAssignmentsWithDiffs(courseId, assignments);
          return assignments;
        },
        onRevalidated: async (_fresh, changed) => {
          if (detectedDiffs || changed) {
            await client.invalidateQueries({ queryKey: ["offline", "assignment-diffs"] });
          }
        },
      });
    },
  });
}

export function courseAnnouncementsQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseAnnouncements(token, courseId),
    queryFn: ({ client, queryKey }): Promise<CanvasAnnouncement[]> =>
      runCacheFirstQuery({
        client,
        queryKey,
        readCached: async () => {
          const cached = await getStoredCourseAnnouncements(courseId);
          return cached.length > 0 ? { hit: true, data: cached } : { hit: false, fallback: [] };
        },
        fetchAndPersist: async () => {
          const announcements = await createCanvasRepository(token).getCourseAnnouncements(courseId);
          await saveCourseAnnouncements(courseId, announcements);
          return announcements;
        },
      }),
  });
}

export function courseTabsQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseTabs(token, courseId),
    queryFn: ({ client, queryKey }): Promise<CanvasCourseTab[]> =>
      runCacheFirstQuery({
        client,
        queryKey,
        readCached: async () => {
          const cached = await getStoredCourseTabs(courseId);
          return cached !== null ? { hit: true, data: cached } : { hit: false, fallback: [] };
        },
        fetchAndPersist: async () => {
          const tabs = await createCanvasRepository(token).getCourseTabs(courseId);
          await saveCourseTabs(courseId, tabs);
          return tabs;
        },
      }),
  });
}

export function coursePeopleQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.coursePeople(token, courseId),
    queryFn: ({ client, queryKey }): Promise<CanvasCourseUser[]> =>
      runCacheFirstQuery({
        client,
        queryKey,
        readCached: async () => {
          const cached = await getStoredCoursePeople(courseId);
          return cached.length > 0 ? { hit: true, data: cached } : { hit: false, fallback: [] };
        },
        fetchAndPersist: async () => {
          const people = await createCanvasRepository(token).getCoursePeople(courseId);
          await saveCoursePeople(courseId, people);
          return people;
        },
        onNetworkError: async (error) => {
          if (isCanvasApiError(error) && error.status === 403) {
            throw error;
          }
          return { handled: false };
        },
      }),
  });
}

export function courseConferencesQueryOptions(token: string, courseId: number) {
  return queryOptions({
    queryKey: canvasQueryKeys.courseConferences(token, courseId),
    queryFn: ({ client, queryKey }): Promise<CanvasConference[]> =>
      runCacheFirstQuery({
        client,
        queryKey,
        readCached: async () => {
          const cached = await getStoredCourseConferences(courseId);
          return cached.length > 0 ? { hit: true, data: cached } : { hit: false, fallback: [] };
        },
        fetchAndPersist: async () => {
          const conferences = await createCanvasRepository(token).getCourseConferences(courseId);
          await saveCourseConferences(courseId, conferences);
          return conferences;
        },
      }),
  });
}

export function favoriteAssignmentsQueryOptions(token: string) {
  return queryOptions({
    queryKey: canvasQueryKeys.favoriteAssignments(token),
    queryFn: ({ client, queryKey }): Promise<FavoriteCoursesAssignmentsData> =>
      runCacheFirstQuery({
        client,
        queryKey,
        readCached: async () => {
          const courses = await getStoredFavoriteCourses();
          if (courses.length === 0) {
            return {
              hit: false,
              fallback: { courses: [], assignments: [], courseNameById: {}, diffs: [] },
            };
          }
          const [assignments, diffs] = await Promise.all([
            getStoredAssignmentsForCourses(courses.map((c) => c.id)),
            getAllStoredAssignmentDiffs(),
          ]);
          const courseNameById = Object.fromEntries(
            courses.map((course) => [course.id, course.name]),
          );
          return {
            hit: true,
            data: { courses, assignments, courseNameById, diffs },
          };
        },
        fetchAndPersist: async ({ isStale }) => {
          const canvasClient = createCanvasRepository(token);
          const courses = await canvasClient.getFavoriteCourses();
          if (isStale()) {
            return { courses, assignments: [], courseNameById: {}, diffs: [] };
          }
          await saveFavoriteCourses(courses);
          const assignmentsByCourse = await runWithConcurrency(courses, 2, async (course) => {
            const list = await canvasClient.getCourseAssignments(course.id);
            await persistAssignmentsWithDiffs(course.id, list, isStale);
            return list;
          });
          if (isStale()) {
            return { courses, assignments: [], courseNameById: {}, diffs: [] };
          }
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
        },
        onRevalidated: async (_fresh, changed) => {
          if (changed) {
            await client.invalidateQueries({ queryKey: ["offline", "assignment-diffs"] });
          }
        },
      }),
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
    queryFn: (): Promise<OfflineStorageUsage> => getOfflineStorageUsage(),
  });
}
