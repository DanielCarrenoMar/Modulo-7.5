import {
  isActiveCustomEvent,
  isCustomEventUid,
  mergeCustomCalendarEvents,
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
  type CustomCalendarEvent,
  type ScheduleBlock,
} from "@modulo7/shared";
import Dexie, { type Table } from "dexie";

export interface StoredCourse extends CanvasCourse {
  isFavorite: boolean;
  filesAccessForbidden?: boolean;
  lastSyncedAt?: string;
  allCoursesOrder?: number;
  credits?: number | null;
}

export interface StoredCourseTabs {
  courseId: number;
  tabs: CanvasCourseTab[];
}

export interface StoredCourseFrontPage {
  courseId: number;
  page: CanvasPage | null;
}

export interface StoredModule extends CanvasModule {
  courseId: number;
}

export interface StoredFile extends CanvasFile {
  courseId: number;
  linkedInModule: boolean;
  cachedOffline: boolean;
}

export interface StoredFileBlob {
  fileId: number;
  courseId: number;
  blob: Blob;
  sizeBytes: number;
  mimeType: string;
  displayName: string;
  filename: string;
  updatedAt: string;
}

export interface StoredImageBlob {
  url: string;
  courseId: number;
  blob: Blob;
  bytes?: ArrayBuffer;
  sizeBytes: number;
  mimeType: string;
  updatedAt: string;
  isCourseCover?: boolean;
}

export interface StoredAnnouncement extends CanvasAnnouncement {
  courseId: number;
}

export interface StoredPage extends CanvasPage {
  key: string;
  courseId: number;
}

export interface StoredPerson extends CanvasCourseUser {
  key: string;
  courseId: number;
  order?: number;
}

export interface StoredConference extends CanvasConference {
  courseId: number;
}

export interface StoredCourseAbsence {
  courseId: number;
  count: number;
  updatedAt: string;
}

export interface StoredMetaEntry {
  key: string;
  value: unknown;
}

export type StoredUsageItemKind = "file" | "image";

export interface StoredFileStorageUsage {
  id: string;
  kind: StoredUsageItemKind;
  fileId?: number;
  imageUrl?: string;
  courseId: number;
  courseName: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  updatedAt: string;
}

export interface CourseStorageUsage {
  courseId: number;
  courseName: string;
  totalBytes: number;
  fileCount: number;
  files: StoredFileStorageUsage[];
}

export interface CachedRequestsStorageUsage {
  totalBytes: number;
  entryCount: number;
}

export interface OfflineStorageUsage {
  courses: CourseStorageUsage[];
  cachedRequests: CachedRequestsStorageUsage;
}

export type SaveFileBlobResult = { ok: true } | { ok: false; error: "quota_exceeded" | "unknown" };

export interface Modulo7DbTables {
  courses: Table<StoredCourse, number>;
  courseTabs: Table<StoredCourseTabs, number>;
  courseFrontPages: Table<StoredCourseFrontPage, number>;
  modules: Table<StoredModule, number>;
  files: Table<StoredFile, number>;
  fileBlobs: Table<StoredFileBlob, number>;
  imageBlobs: Table<StoredImageBlob, string>;
  assignments: Table<CanvasAssignment, number>;
  assignmentDiffs: Table<AssignmentDiffRecord, string>;
  announcements: Table<StoredAnnouncement, number>;
  pages: Table<StoredPage, string>;
  people: Table<StoredPerson, string>;
  conferences: Table<StoredConference, number>;
  scheduleBlocks: Table<ScheduleBlock, string>;
  courseAbsences: Table<StoredCourseAbsence, number>;
  meta: Table<StoredMetaEntry, string>;
}

type Modulo7Database = Dexie & Modulo7DbTables;

const DB_NAME = "Modulo7DB";
const ALL_COURSES_ORDER_META_KEY = "allCoursesOrder";

let activeDb: Modulo7Database | null = null;
let dbResetListeners: Array<() => void> = [];

export function onDatabaseReset(listener: () => void): () => void {
  dbResetListeners = [...dbResetListeners, listener];
  return () => {
    dbResetListeners = dbResetListeners.filter((item) => item !== listener);
  };
}

let dbResetEpoch = 0;

export function getDbResetEpoch(): number {
  return dbResetEpoch;
}

function notifyDatabaseReset(): void {
  dbResetEpoch += 1;
  for (const listener of dbResetListeners) {
    listener();
  }
}

function resetDbInstance(): void {
  activeDb = null;
}

export function closeModulo7Db(): void {
  const db = activeDb;
  activeDb = null;
  notifyDatabaseReset();
  if (db) {
    db.close();
  }
}

export async function clearActiveDatabaseForTests(): Promise<void> {
  notifyDatabaseReset();
  if (!activeDb) {
    return;
  }
  const db = activeDb;
  await Promise.all(db.tables.map((table) => table.clear()));
}

function createDatabaseInstance(): Modulo7Database {
  const db = Reflect.construct(Dexie, [DB_NAME]) as Modulo7Database;
  db.version(1).stores({
    courses: "id, isFavorite",
    courseTabs: "courseId",
    courseFrontPages: "courseId",
    modules: "id, courseId",
    files: "id, courseId",
    fileBlobs: "fileId, courseId",
    assignments: "id, course_id",
    assignmentDiffs: "id, courseId, assignmentId, detectedAt",
    announcements: "id, courseId",
    pages: "key, courseId, url",
    people: "key, courseId, id",
    conferences: "id, courseId",
    meta: "key",
  });
  db.version(2).stores({
    courses: "id, isFavorite",
    courseTabs: "courseId",
    courseFrontPages: "courseId",
    modules: "id, courseId",
    files: "id, courseId",
    fileBlobs: "fileId, courseId",
    imageBlobs: "url, courseId",
    assignments: "id, course_id",
    assignmentDiffs: "id, courseId, assignmentId, detectedAt",
    announcements: "id, courseId",
    pages: "key, courseId, url",
    people: "key, courseId, id",
    conferences: "id, courseId",
    meta: "key",
  });
  db.version(3).stores({
    courses: "id, isFavorite",
    courseTabs: "courseId",
    courseFrontPages: "courseId",
    modules: "id, courseId",
    files: "id, courseId",
    fileBlobs: "fileId, courseId",
    imageBlobs: "url, courseId",
    assignments: "id, course_id",
    assignmentDiffs: "id, courseId, assignmentId, detectedAt",
    announcements: "id, courseId",
    pages: "key, courseId, url",
    people: "key, courseId, id",
    conferences: "id, courseId",
    scheduleBlocks: "id, nrc, dayOfWeek",
    meta: "key",
  });
  db.version(4).stores({
    courses: "id, isFavorite",
    courseTabs: "courseId",
    courseFrontPages: "courseId",
    modules: "id, courseId",
    files: "id, courseId",
    fileBlobs: "fileId, courseId",
    imageBlobs: "url, courseId",
    assignments: "id, course_id",
    assignmentDiffs: "id, courseId, assignmentId, detectedAt",
    announcements: "id, courseId",
    pages: "key, courseId, url",
    people: "key, courseId, id",
    conferences: "id, courseId",
    scheduleBlocks: "id, nrc, dayOfWeek",
    courseAbsences: "courseId",
    meta: "key",
  });
  db.on("versionchange", () => {
    db.close();
    resetDbInstance();
  });
  return db;
}

export function getModulo7Db(): Modulo7Database {
  if (!activeDb) {
    activeDb = createDatabaseInstance();
  }
  return activeDb;
}

export function isQuotaExceededError(error: unknown): boolean {
  if (!error) {
    return false;
  }
  if (typeof error === "object") {
    const record = error as { name?: unknown; inner?: unknown; message?: unknown };
    if (record.name === "QuotaExceededError") {
      return true;
    }
    if (record.inner && isQuotaExceededError(record.inner)) {
      return true;
    }
    if (typeof record.message === "string" && /QuotaExceededError|quota/i.test(record.message)) {
      return true;
    }
  }
  return /QuotaExceededError/i.test(String(error));
}

async function withDbRecovery<T>(operation: (db: Modulo7Database) => Promise<T>): Promise<T> {
  try {
    return await operation(getModulo7Db());
  } catch (error) {
    const errorName =
      error && typeof error === "object" && "name" in error ? String(error.name) : "";
    if (errorName === "DatabaseClosedError" || errorName === "InvalidStateError") {
      resetDbInstance();
      return await operation(getModulo7Db());
    }
    throw error;
  }
}

export async function saveMetaValue(key: string, value: unknown): Promise<void> {
  await withDbRecovery((db) => db.meta.put({ key, value }));
}

export async function getMetaValue<T>(key: string): Promise<T | null> {
  const entry = await withDbRecovery((db) => db.meta.get(key));
  return entry ? (entry.value as T) : null;
}

export async function saveFavoriteCourses(courses: readonly CanvasCourse[]): Promise<void> {
  const now = (Reflect.construct(Date, []) as Date).toISOString();
  const favoriteIds: Record<number, true> = {};
  for (const course of courses) {
    favoriteIds[course.id] = true;
  }

  await withDbRecovery(async (db) => {
    const [existing, effectivePositions] = await Promise.all([
      db.courses.toArray(),
      getEffectiveDashboardPositionsFromDb(db),
    ]);
    const existingById: Record<number, StoredCourse> = {};
    for (const item of existing) {
      existingById[item.id] = item;
    }

    const updates: StoredCourse[] = courses.map((course) => {
      const prev = existingById[course.id];
      return {
        ...prev,
        ...course,
        image_download_url: course.image_download_url ?? prev?.image_download_url ?? null,
        is_favorite: true,
        isFavorite: true,
        lastSyncedAt: now,
      };
    });

    for (const prev of existing) {
      if (prev.isFavorite && !favoriteIds[prev.id]) {
        updates.push({
          ...prev,
          is_favorite: false,
          isFavorite: false,
        });
      }
    }

    if (updates.length > 0) {
      await db.courses.bulkPut(updates);
    }

    if (!effectivePositions && courses.length > 0) {
      await db.meta.put({
        key: DASHBOARD_POSITIONS_META_KEY,
        value: buildDashboardPositionsMap(courses),
      });
    }
  });
}

export async function saveAllCourses(courses: readonly CanvasCourse[]): Promise<void> {
  await withDbRecovery(async (db) => {
    const existing = await db.courses.toArray();
    const existingById: Record<number, StoredCourse> = {};
    for (const item of existing) {
      existingById[item.id] = item;
    }
    const records: StoredCourse[] = courses.map((course, index) => {
      const prev = existingById[course.id];
      return {
        ...prev,
        ...course,
        image_download_url: course.image_download_url ?? prev?.image_download_url ?? null,
        isFavorite: course.is_favorite ?? prev?.isFavorite ?? false,
        allCoursesOrder: index,
      };
    });
    if (records.length > 0) {
      await db.courses.bulkPut(records);
    }
    await db.meta.put({
      key: ALL_COURSES_ORDER_META_KEY,
      value: courses.map((course) => course.id),
    });
  });
}

export async function saveCourseDetail(
  course: CanvasCourse,
  extra?: { filesAccessForbidden?: boolean },
): Promise<void> {
  await withDbRecovery(async (db) => {
    const existing = await db.courses.get(course.id);
    await db.courses.put({
      ...existing,
      ...course,
      image_download_url: course.image_download_url ?? existing?.image_download_url ?? null,
      isFavorite: existing?.isFavorite ?? course.is_favorite ?? false,
      filesAccessForbidden: extra?.filesAccessForbidden ?? existing?.filesAccessForbidden,
      lastSyncedAt: (Reflect.construct(Date, []) as Date).toISOString(),
    });
  });
}

export async function setCourseFilesForbidden(courseId: number, forbidden: boolean): Promise<void> {
  await withDbRecovery(async (db) => {
    const existing = await db.courses.get(courseId);
    if (existing) {
      await db.courses.put({ ...existing, filesAccessForbidden: forbidden });
    }
  });
}

export async function setCourseFavoriteStatus(
  course: CanvasCourse,
  isFavorite: boolean,
): Promise<void> {
  await withDbRecovery(async (db) => {
    const existing = await db.courses.get(course.id);
    await db.courses.put({
      ...existing,
      ...course,
      image_download_url: course.image_download_url ?? existing?.image_download_url ?? null,
      is_favorite: isFavorite,
      isFavorite,
    });
  });
}

function compareCourseOrder(
  aOrder: number | undefined,
  bOrder: number | undefined,
  aId: number,
  bId: number,
): number {
  const orderDiff = (aOrder ?? Number.MAX_SAFE_INTEGER) - (bOrder ?? Number.MAX_SAFE_INTEGER);
  return orderDiff !== 0 ? orderDiff : aId - bId;
}

export async function getStoredFavoriteCourses(): Promise<StoredCourse[]> {
  return withDbRecovery(async (db) => {
    const [all, effectivePositions] = await Promise.all([
      db.courses.toArray(),
      getEffectiveDashboardPositionsFromDb(db),
    ]);
    const favorites = all.filter((course) => course.isFavorite).sort((a, b) => a.id - b.id);
    return effectivePositions
      ? sortCoursesByDashboardPositions(favorites, effectivePositions)
      : favorites;
  });
}

export async function getStoredAllCourses(): Promise<StoredCourse[]> {
  return withDbRecovery(async (db) => {
    const [courses, orderEntry] = await Promise.all([
      db.courses.toArray(),
      db.meta.get(ALL_COURSES_ORDER_META_KEY),
    ]);
    const orderedIds = Array.isArray(orderEntry?.value) ? (orderEntry.value as number[]) : null;
    if (!orderedIds || orderedIds.length === 0) {
      return courses.sort((a, b) =>
        compareCourseOrder(a.allCoursesOrder, b.allCoursesOrder, a.id, b.id),
      );
    }

    const courseById = new Map<number, StoredCourse>();
    for (const course of courses) {
      courseById.set(course.id, course);
    }

    const ordered: StoredCourse[] = [];
    const seen = new Set<number>();
    for (const id of orderedIds) {
      const course = courseById.get(id);
      if (course && !seen.has(id)) {
        ordered.push(course);
        seen.add(id);
      }
    }
    for (const course of courses) {
      if (!seen.has(course.id)) {
        ordered.push(course);
      }
    }
    return ordered;
  });
}

export async function getStoredCourse(courseId: number): Promise<StoredCourse | null> {
  const course = await withDbRecovery((db) => db.courses.get(courseId));
  return course ?? null;
}

export async function saveCourseTabs(
  courseId: number,
  tabs: readonly CanvasCourseTab[],
): Promise<void> {
  await withDbRecovery((db) => db.courseTabs.put({ courseId, tabs: [...tabs] }));
}

export async function getStoredCourseTabs(courseId: number): Promise<CanvasCourseTab[] | null> {
  const entry = await withDbRecovery((db) => db.courseTabs.get(courseId));
  return entry ? entry.tabs : null;
}

export async function saveCourseFrontPage(
  courseId: number,
  page: CanvasPage | null,
): Promise<void> {
  await withDbRecovery((db) => db.courseFrontPages.put({ courseId, page }));
}

export async function getStoredCourseFrontPage(
  courseId: number,
): Promise<{ found: true; page: CanvasPage | null } | { found: false }> {
  const entry = await withDbRecovery((db) => db.courseFrontPages.get(courseId));
  if (!entry) {
    return { found: false };
  }
  return { found: true, page: entry.page };
}

export async function saveCourseModules(
  courseId: number,
  modules: readonly CanvasModule[],
): Promise<void> {
  await withDbRecovery(async (db) => {
    await db.modules.where("courseId").equals(courseId).delete();
    if (modules.length > 0) {
      await db.modules.bulkPut(modules.map((mod) => ({ ...mod, courseId })));
    }
  });
}

export async function getStoredCourseModules(courseId: number): Promise<StoredModule[]> {
  return withDbRecovery((db) => db.modules.where("courseId").equals(courseId).toArray());
}

export async function getStoredModulesForCourses(
  courseIds: readonly number[],
): Promise<StoredModule[]> {
  if (courseIds.length === 0) {
    return [];
  }
  return withDbRecovery((db) =>
    db.modules
      .where("courseId")
      .anyOf([...courseIds])
      .toArray(),
  );
}

export async function saveCourseFiles(
  courseId: number,
  files: readonly CanvasFile[],
  linkedFileIds: Readonly<Record<number, true>>,
): Promise<void> {
  await withDbRecovery(async (db) => {
    const cachedBlobs = await db.fileBlobs.where("courseId").equals(courseId).toArray();
    const cachedByFileId: Record<number, true> = {};
    for (const blobRecord of cachedBlobs) {
      cachedByFileId[blobRecord.fileId] = true;
    }

    await db.files.where("courseId").equals(courseId).delete();
    if (files.length > 0) {
      await db.files.bulkPut(
        files.map((file) => ({
          ...file,
          courseId,
          linkedInModule: Boolean(linkedFileIds[file.id]),
          cachedOffline: Boolean(cachedByFileId[file.id]),
        })),
      );
    }
  });
}

export async function getStoredCourseFiles(courseId: number): Promise<StoredFile[]> {
  return withDbRecovery((db) => db.files.where("courseId").equals(courseId).toArray());
}

export async function getStoredFilesForCourses(
  courseIds: readonly number[],
): Promise<StoredFile[]> {
  if (courseIds.length === 0) {
    return [];
  }
  return withDbRecovery((db) =>
    db.files
      .where("courseId")
      .anyOf([...courseIds])
      .toArray(),
  );
}

export async function getStoredFileById(fileId: number): Promise<StoredFile | null> {
  const file = await withDbRecovery((db) => db.files.get(fileId));
  return file ?? null;
}

export async function saveFileBlob(record: StoredFileBlob): Promise<SaveFileBlobResult> {
  try {
    await withDbRecovery(async (db) => {
      await db.fileBlobs.put(record);
      const existingFile = await db.files.get(record.fileId);
      if (existingFile) {
        await db.files.put({ ...existingFile, cachedOffline: true });
      }
    });
    return { ok: true };
  } catch (error) {
    if (isQuotaExceededError(error)) {
      return { ok: false, error: "quota_exceeded" };
    }
    return { ok: false, error: "unknown" };
  }
}

export async function getStoredFileBlob(fileId: number): Promise<StoredFileBlob | null> {
  const record = await withDbRecovery((db) => db.fileBlobs.get(fileId));
  return record ?? null;
}

export async function saveImageBlob(record: StoredImageBlob): Promise<SaveFileBlobResult> {
  try {
    await withDbRecovery((db) =>
      db.transaction("rw", db.imageBlobs, async () => {
        if (record.isCourseCover) {
          // Keep only one cover entry per course so rotated signed URLs don't accumulate in storage.
          const existingForCourse = await db.imageBlobs
            .where("courseId")
            .equals(record.courseId)
            .toArray();
          const staleCoverUrls = existingForCourse
            .filter((entry) => entry.isCourseCover && entry.url !== record.url)
            .map((entry) => entry.url);
          if (staleCoverUrls.length > 0) {
            await db.imageBlobs.bulkDelete(staleCoverUrls);
          }
        }
        await db.imageBlobs.put(record);
      }),
    );
    return { ok: true };
  } catch (error) {
    if (isQuotaExceededError(error)) {
      return { ok: false, error: "quota_exceeded" };
    }
    return { ok: false, error: "unknown" };
  }
}

export async function getStoredImageBlob(url: string): Promise<StoredImageBlob | null> {
  const record = await withDbRecovery((db) => db.imageBlobs.get(url));
  return record ?? null;
}

export async function getStoredCourseCoverImageBlob(
  courseId: number,
): Promise<StoredImageBlob | null> {
  const records = await withDbRecovery((db) =>
    db.imageBlobs.where("courseId").equals(courseId).toArray(),
  );
  const covers = records.filter((record) => record.isCourseCover);
  if (covers.length === 0) {
    return null;
  }
  covers.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return covers[0] ?? null;
}

export async function getStoredImageBlobsByUrls(
  urls: readonly string[],
): Promise<Record<string, StoredImageBlob>> {
  if (urls.length === 0) {
    return {};
  }
  const uniqueUrls = Array.from(new Set(urls));
  const records = await withDbRecovery((db) => db.imageBlobs.bulkGet(uniqueUrls));
  const result: Record<string, StoredImageBlob> = {};
  for (const record of records) {
    if (record) {
      result[record.url] = record;
    }
  }
  return result;
}

export async function getCachedFileIdsForCourse(courseId: number): Promise<number[]> {
  const blobs = await withDbRecovery((db) =>
    db.fileBlobs.where("courseId").equals(courseId).toArray(),
  );
  return blobs.map((item) => item.fileId);
}

let cachedTextEncoder: TextEncoder | null | undefined;

function estimateSerializedBytes(records: readonly unknown[]): number {
  if (records.length === 0) {
    return 0;
  }
  try {
    const serialized = JSON.stringify(records);
    if (cachedTextEncoder === undefined) {
      cachedTextEncoder =
        typeof TextEncoder === "function"
          ? (Reflect.construct(TextEncoder, []) as TextEncoder)
          : null;
    }
    return cachedTextEncoder
      ? cachedTextEncoder.encode(serialized).byteLength
      : serialized.length * 2;
  } catch {
    return 0;
  }
}

function deriveImageDisplayName(imageBlob: StoredImageBlob): string {
  if (imageBlob.isCourseCover) {
    return "Portada del curso";
  }
  const parsed = URL.parse(imageBlob.url);
  if (parsed) {
    const lastSegment = parsed.pathname.split("/").filter(Boolean).pop();
    if (lastSegment) {
      try {
        return decodeURIComponent(lastSegment);
      } catch {
        return lastSegment;
      }
    }
  }
  return "Imagen en caché";
}

export async function getOfflineStorageUsage(): Promise<OfflineStorageUsage> {
  return withDbRecovery(async (db) => {
    const [
      blobs,
      imageBlobs,
      courses,
      courseTabs,
      courseFrontPages,
      modules,
      files,
      assignments,
      assignmentDiffs,
      announcements,
      pages,
      people,
      conferences,
      scheduleBlocks,
      meta,
    ] = await Promise.all([
      db.fileBlobs.toArray(),
      db.imageBlobs.toArray(),
      db.courses.toArray(),
      db.courseTabs.toArray(),
      db.courseFrontPages.toArray(),
      db.modules.toArray(),
      db.files.toArray(),
      db.assignments.toArray(),
      db.assignmentDiffs.toArray(),
      db.announcements.toArray(),
      db.pages.toArray(),
      db.people.toArray(),
      db.conferences.toArray(),
      db.scheduleBlocks.toArray(),
      db.meta.toArray(),
    ]);

    const courseNameById: Record<number, string> = {};
    for (const course of courses) {
      courseNameById[course.id] = course.name;
    }

    const usageMap: Record<number, CourseStorageUsage> = {};
    const addEntry = (item: StoredFileStorageUsage) => {
      const current = usageMap[item.courseId];
      if (current) {
        current.totalBytes += item.sizeBytes;
        current.fileCount += 1;
        current.files.push(item);
      } else {
        usageMap[item.courseId] = {
          courseId: item.courseId,
          courseName: item.courseName,
          totalBytes: item.sizeBytes,
          fileCount: 1,
          files: [item],
        };
      }
    };

    for (const blob of blobs) {
      const courseName = courseNameById[blob.courseId] ?? `Curso ${blob.courseId}`;
      addEntry({
        id: `file:${blob.fileId}`,
        kind: "file",
        fileId: blob.fileId,
        courseId: blob.courseId,
        courseName,
        name: blob.displayName || blob.filename || `Archivo ${blob.fileId}`,
        mimeType: blob.mimeType,
        sizeBytes: blob.sizeBytes,
        updatedAt: blob.updatedAt,
      });
    }
    for (const imageBlob of imageBlobs) {
      const courseName = courseNameById[imageBlob.courseId] ?? `Curso ${imageBlob.courseId}`;
      addEntry({
        id: `image:${imageBlob.url}`,
        kind: "image",
        imageUrl: imageBlob.url,
        courseId: imageBlob.courseId,
        courseName,
        name: deriveImageDisplayName(imageBlob),
        mimeType: imageBlob.mimeType,
        sizeBytes: imageBlob.sizeBytes,
        updatedAt: imageBlob.updatedAt,
      });
    }

    const cachedRequestTables: ReadonlyArray<readonly unknown[]> = [
      courses,
      courseTabs,
      courseFrontPages,
      modules,
      files,
      assignments,
      assignmentDiffs,
      announcements,
      pages,
      people,
      conferences,
      scheduleBlocks,
      meta,
    ];

    let cachedRequestBytes = 0;
    let cachedRequestCount = 0;
    for (const rows of cachedRequestTables) {
      cachedRequestCount += rows.length;
      cachedRequestBytes += estimateSerializedBytes(rows);
    }

    const sortedCourses = Object.values(usageMap)
      .map((entry) => ({
        ...entry,
        files: entry.files.sort(
          (a, b) => b.sizeBytes - a.sizeBytes || a.name.localeCompare(b.name, "es"),
        ),
      }))
      .sort(
        (a, b) => b.totalBytes - a.totalBytes || a.courseName.localeCompare(b.courseName, "es"),
      );

    return {
      courses: sortedCourses,
      cachedRequests: {
        totalBytes: cachedRequestBytes,
        entryCount: cachedRequestCount,
      },
    };
  });
}

export async function clearSingleStorageItem(item: {
  kind: StoredUsageItemKind;
  fileId?: number;
  imageUrl?: string;
}): Promise<void> {
  await withDbRecovery(async (db) => {
    if (item.kind === "file" && item.fileId !== undefined) {
      await db.fileBlobs.delete(item.fileId);
      const existingFile = await db.files.get(item.fileId);
      if (existingFile) {
        await db.files.put({ ...existingFile, cachedOffline: false });
      }
    } else if (item.kind === "image" && item.imageUrl) {
      await db.imageBlobs.delete(item.imageUrl);
    }
  });
}

export async function getStorageUsageByCourse(): Promise<CourseStorageUsage[]> {
  const usage = await getOfflineStorageUsage();
  return usage.courses;
}

export async function clearCourseFileDownloads(courseId: number): Promise<void> {
  await withDbRecovery(async (db) => {
    await db.fileBlobs.where("courseId").equals(courseId).delete();
    await db.imageBlobs.where("courseId").equals(courseId).delete();
    const files = await db.files.where("courseId").equals(courseId).toArray();
    if (files.length > 0) {
      await db.files.bulkPut(files.map((file) => ({ ...file, cachedOffline: false })));
    }
  });
}

export async function clearAllFileDownloads(): Promise<void> {
  await withDbRecovery(async (db) => {
    await db.fileBlobs.clear();
    await db.imageBlobs.clear();
    const files = await db.files.toArray();
    if (files.length > 0) {
      await db.files.bulkPut(files.map((file) => ({ ...file, cachedOffline: false })));
    }
  });
}

export async function clearCachedRequests(): Promise<void> {
  await withDbRecovery(async (db) => {
    await Promise.all([
      db.courses.clear(),
      db.courseTabs.clear(),
      db.courseFrontPages.clear(),
      db.modules.clear(),
      db.files.clear(),
      db.assignments.clear(),
      db.assignmentDiffs.clear(),
      db.announcements.clear(),
      db.pages.clear(),
      db.people.clear(),
      db.conferences.clear(),
      db.meta.clear(),
    ]);
  });
}

export async function clearAllOfflineStorage(): Promise<void> {
  await withDbRecovery(async (db) => {
    await Promise.all([
      db.fileBlobs.clear(),
      db.imageBlobs.clear(),
      db.courses.clear(),
      db.courseTabs.clear(),
      db.courseFrontPages.clear(),
      db.modules.clear(),
      db.files.clear(),
      db.assignments.clear(),
      db.assignmentDiffs.clear(),
      db.announcements.clear(),
      db.pages.clear(),
      db.people.clear(),
      db.conferences.clear(),
      db.scheduleBlocks.clear(),
      db.meta.clear(),
    ]);
  });
}

export async function saveCourseAssignments(
  courseId: number,
  assignments: readonly CanvasAssignment[],
): Promise<void> {
  await withDbRecovery(async (db) => {
    await db.assignments.where("course_id").equals(courseId).delete();
    if (assignments.length > 0) {
      await db.assignments.bulkPut([...assignments]);
    }
  });
}

export async function getStoredCourseAssignments(courseId: number): Promise<CanvasAssignment[]> {
  return withDbRecovery((db) => db.assignments.where("course_id").equals(courseId).toArray());
}

export async function getStoredAssignmentsForCourses(
  courseIds: readonly number[],
): Promise<CanvasAssignment[]> {
  if (courseIds.length === 0) {
    return [];
  }
  return withDbRecovery((db) =>
    db.assignments
      .where("course_id")
      .anyOf([...courseIds])
      .toArray(),
  );
}

export async function saveAssignmentDiffs(diffs: readonly AssignmentDiffRecord[]): Promise<void> {
  if (diffs.length === 0) {
    return;
  }
  await withDbRecovery((db) => db.assignmentDiffs.bulkPut([...diffs]));
}

export async function getAllStoredAssignmentDiffs(): Promise<AssignmentDiffRecord[]> {
  return withDbRecovery(async (db) => {
    const diffs = await db.assignmentDiffs.toArray();
    return diffs.sort((a, b) => Date.parse(b.detectedAt) - Date.parse(a.detectedAt));
  });
}

export async function getStoredAssignmentDiffsByAssignment(
  courseId: number,
  assignmentId: number,
): Promise<AssignmentDiffRecord[]> {
  return withDbRecovery(async (db) => {
    const diffs = await db.assignmentDiffs.where("assignmentId").equals(assignmentId).toArray();
    return diffs
      .filter((diff) => diff.courseId === courseId)
      .sort((a, b) => Date.parse(b.detectedAt) - Date.parse(a.detectedAt));
  });
}

export async function saveCourseAnnouncements(
  courseId: number,
  announcements: readonly CanvasAnnouncement[],
): Promise<void> {
  await withDbRecovery(async (db) => {
    await db.announcements.where("courseId").equals(courseId).delete();
    if (announcements.length > 0) {
      await db.announcements.bulkPut(
        announcements.map((announcement) => ({ ...announcement, courseId })),
      );
    }
  });
}

export async function getStoredCourseAnnouncements(
  courseId: number,
): Promise<StoredAnnouncement[]> {
  return withDbRecovery((db) => db.announcements.where("courseId").equals(courseId).toArray());
}

export async function saveCoursePage(courseId: number, page: CanvasPage): Promise<void> {
  await withDbRecovery((db) =>
    db.pages.put({
      ...page,
      key: `${courseId}:${page.url}`,
      courseId,
    }),
  );
}

export async function getStoredCoursePage(
  courseId: number,
  pageUrl: string,
): Promise<StoredPage | null> {
  const page = await withDbRecovery((db) => db.pages.get(`${courseId}:${pageUrl}`));
  return page ?? null;
}

export async function getStoredPagesForCourses(
  courseIds: readonly number[],
): Promise<StoredPage[]> {
  if (courseIds.length === 0) {
    return [];
  }
  return withDbRecovery((db) =>
    db.pages
      .where("courseId")
      .anyOf([...courseIds])
      .toArray(),
  );
}

export async function saveCoursePeople(
  courseId: number,
  people: readonly CanvasCourseUser[],
): Promise<void> {
  await withDbRecovery(async (db) => {
    await db.people.where("courseId").equals(courseId).delete();
    if (people.length > 0) {
      await db.people.bulkPut(
        people.map((person, index) => ({
          ...person,
          key: `${courseId}:${person.id}`,
          courseId,
          order: index,
        })),
      );
    }
  });
}

export async function getStoredCoursePeople(courseId: number): Promise<StoredPerson[]> {
  const people = await withDbRecovery((db) =>
    db.people.where("courseId").equals(courseId).toArray(),
  );
  return people.sort(
    (left, right) => (left.order ?? Number.MAX_SAFE_INTEGER) - (right.order ?? Number.MAX_SAFE_INTEGER),
  );
}

export async function getStoredPeopleForCourses(
  courseIds: readonly number[],
): Promise<StoredPerson[]> {
  if (courseIds.length === 0) {
    return [];
  }
  return withDbRecovery((db) =>
    db.people
      .where("courseId")
      .anyOf([...courseIds])
      .toArray(),
  );
}

export async function getStoredPersonEntriesById(personId: number): Promise<StoredPerson[]> {
  return withDbRecovery((db) => db.people.where("id").equals(personId).toArray());
}

export async function saveCourseConferences(
  courseId: number,
  conferences: readonly CanvasConference[],
): Promise<void> {
  await withDbRecovery(async (db) => {
    await db.conferences.where("courseId").equals(courseId).delete();
    if (conferences.length > 0) {
      await db.conferences.bulkPut(conferences.map((conference) => ({ ...conference, courseId })));
    }
  });
}

export async function getStoredCourseConferences(courseId: number): Promise<StoredConference[]> {
  return withDbRecovery((db) => db.conferences.where("courseId").equals(courseId).toArray());
}

const CUSTOM_EVENTS_META_KEY = "customEvents";
const PENDING_DELETED_CUSTOM_EVENT_IDS_META_KEY = "pendingDeletedCustomEventIds";
const PENDING_UPDATED_CUSTOM_EVENT_IDS_META_KEY = "pendingUpdatedCustomEventIds";
const DASHBOARD_POSITIONS_META_KEY = "dashboardPositions";
const PENDING_DASHBOARD_POSITIONS_META_KEY = "pendingDashboardPositions";
const DELETED_CALENDAR_EVENT_UIDS_META_KEY = "deletedCalendarEventUids";

export async function saveCustomEvents(events: readonly CustomCalendarEvent[]): Promise<void> {
  await saveMetaValue(CUSTOM_EVENTS_META_KEY, [...events]);
}

export async function clearStoredCalendarEventsData(): Promise<void> {
  await Promise.all([
    saveMetaValue(CUSTOM_EVENTS_META_KEY, []),
    saveMetaValue(PENDING_DELETED_CUSTOM_EVENT_IDS_META_KEY, []),
    saveMetaValue(PENDING_UPDATED_CUSTOM_EVENT_IDS_META_KEY, []),
    saveMetaValue(DELETED_CALENDAR_EVENT_UIDS_META_KEY, []),
  ]);
}

export async function getAllStoredCustomEvents(): Promise<CustomCalendarEvent[]> {
  const stored = await getMetaValue<CustomCalendarEvent[]>(CUSTOM_EVENTS_META_KEY);
  return Array.isArray(stored) ? stored : [];
}

export async function getStoredCustomEvents(): Promise<CustomCalendarEvent[]> {
  const all = await getAllStoredCustomEvents();
  return all.filter(isActiveCustomEvent);
}

export async function deleteCustomEvent(eventId: string): Promise<CustomCalendarEvent[]> {
  const existing = await getAllStoredCustomEvents();
  const nowIso = Reflect.construct(Date, []).toISOString();
  let changed = false;
  const next = existing.map((item) => {
    if (item.id !== eventId) {
      return item;
    }
    changed = true;
    return {
      ...item,
      updatedAt: nowIso,
      deletedAt: nowIso,
    };
  });
  if (changed) {
    await saveCustomEvents(next);
  }
  return next.filter(isActiveCustomEvent);
}

export async function getPendingDeletedCustomEventIds(): Promise<string[]> {
  const stored = await getMetaValue<string[]>(PENDING_DELETED_CUSTOM_EVENT_IDS_META_KEY);
  return Array.isArray(stored)
    ? stored.filter((id) => typeof id === "string" && id.trim().length > 0)
    : [];
}

export async function addPendingDeletedCustomEventId(eventId: string): Promise<string[]> {
  const existing = await getPendingDeletedCustomEventIds();
  if (existing.includes(eventId)) {
    return existing;
  }
  const next = [...existing, eventId];
  await saveMetaValue(PENDING_DELETED_CUSTOM_EVENT_IDS_META_KEY, next);
  return next;
}

export async function removePendingDeletedCustomEventId(eventId: string): Promise<string[]> {
  const existing = await getPendingDeletedCustomEventIds();
  const next = existing.filter((id) => id !== eventId);
  if (next.length !== existing.length) {
    await saveMetaValue(PENDING_DELETED_CUSTOM_EVENT_IDS_META_KEY, next);
  }
  return next;
}

export async function mergeCustomEvents(
  events: readonly CustomCalendarEvent[],
): Promise<CustomCalendarEvent[]> {
  const existing = await getAllStoredCustomEvents();
  const next = mergeCustomCalendarEvents(existing, events);
  if (JSON.stringify(existing) !== JSON.stringify(next)) {
    await saveCustomEvents(next);
  }
  return next.filter(isActiveCustomEvent);
}

export async function getDeletedCalendarEventUids(): Promise<string[]> {
  const stored = await getMetaValue<string[]>(DELETED_CALENDAR_EVENT_UIDS_META_KEY);
  return Array.isArray(stored)
    ? stored.filter(
        (uid) => typeof uid === "string" && uid.trim().length > 0 && !isCustomEventUid(uid),
      )
    : [];
}

export async function addDeletedCalendarEventUid(uid: string): Promise<string[]> {
  const existing = await getDeletedCalendarEventUids();
  if (isCustomEventUid(uid) || existing.includes(uid)) {
    return existing;
  }
  const next = [...existing, uid];
  await saveMetaValue(DELETED_CALENDAR_EVENT_UIDS_META_KEY, next);
  return next;
}

export async function mergeDeletedCalendarEventUids(uids: readonly string[]): Promise<string[]> {
  const rawStored = await getMetaValue<string[]>(DELETED_CALENDAR_EVENT_UIDS_META_KEY);
  const existing = Array.isArray(rawStored) ? rawStored : [];
  const next = existing.filter(
    (uid) => typeof uid === "string" && uid.trim().length > 0 && !isCustomEventUid(uid),
  );
  const seen = new Set(next);
  let changed = next.length !== existing.length;

  for (const uid of uids) {
    if (
      typeof uid === "string" &&
      uid.trim().length > 0 &&
      !isCustomEventUid(uid) &&
      !seen.has(uid)
    ) {
      seen.add(uid);
      next.push(uid);
      changed = true;
    }
  }

  if (changed) {
    await saveMetaValue(DELETED_CALENDAR_EVENT_UIDS_META_KEY, next);
  }
  return next;
}

export async function updateCustomEvent(
  updated: CustomCalendarEvent,
): Promise<CustomCalendarEvent[]> {
  const existing = await getAllStoredCustomEvents();
  const nowIso = Reflect.construct(Date, []).toISOString();
  const normalized: CustomCalendarEvent = {
    ...updated,
    updatedAt: updated.updatedAt ?? nowIso,
    deletedAt: updated.deletedAt ?? null,
  };
  let found = false;
  const next = existing.map((item) => {
    if (item.id === normalized.id) {
      found = true;
      return normalized;
    }
    return item;
  });
  if (!found) {
    next.push(normalized);
  }
  await saveCustomEvents(next);
  return next.filter(isActiveCustomEvent);
}

export async function getPendingUpdatedCustomEventIds(): Promise<string[]> {
  const stored = await getMetaValue<string[]>(PENDING_UPDATED_CUSTOM_EVENT_IDS_META_KEY);
  return Array.isArray(stored)
    ? stored.filter((id) => typeof id === "string" && id.trim().length > 0)
    : [];
}

export async function addPendingUpdatedCustomEventId(eventId: string): Promise<string[]> {
  const existing = await getPendingUpdatedCustomEventIds();
  if (existing.includes(eventId)) {
    return existing;
  }
  const next = [...existing, eventId];
  await saveMetaValue(PENDING_UPDATED_CUSTOM_EVENT_IDS_META_KEY, next);
  return next;
}

export async function removePendingUpdatedCustomEventId(eventId: string): Promise<string[]> {
  const existing = await getPendingUpdatedCustomEventIds();
  const next = existing.filter((id) => id !== eventId);
  if (next.length !== existing.length) {
    await saveMetaValue(PENDING_UPDATED_CUSTOM_EVENT_IDS_META_KEY, next);
  }
  return next;
}

export interface PendingDashboardPositions {
  positions: Record<string, number>;
  updatedAt: string;
}

export function buildDashboardPositionsMap(
  courses: readonly Pick<CanvasCourse, "id">[],
): Record<string, number> {
  const positions: Record<string, number> = {};
  courses.forEach((course, index) => {
    positions[`course_${course.id}`] = index;
  });
  return positions;
}

export function sortCoursesByDashboardPositions<T extends Pick<CanvasCourse, "id">>(
  courses: readonly T[],
  positions: Record<string, number> | null | undefined,
): T[] {
  if (!positions || Object.keys(positions).length === 0) {
    return [...courses];
  }
  return courses
    .map((course, index) => ({
      course,
      index,
      position: positions[`course_${course.id}`],
    }))
    .sort((a, b) => {
      const aPos = typeof a.position === "number" ? a.position : Number.MAX_SAFE_INTEGER;
      const bPos = typeof b.position === "number" ? b.position : Number.MAX_SAFE_INTEGER;
      return aPos !== bPos ? aPos - bPos : a.index - b.index;
    })
    .map((entry) => entry.course);
}

function isValidPositionsRecord(value: unknown): value is Record<string, number> {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value as Record<string, unknown>).length > 0
  );
}

async function getEffectiveDashboardPositionsFromDb(
  db: Modulo7Database,
): Promise<Record<string, number> | null> {
  const [pendingEntry, storedEntry] = await Promise.all([
    db.meta.get(PENDING_DASHBOARD_POSITIONS_META_KEY),
    db.meta.get(DASHBOARD_POSITIONS_META_KEY),
  ]);
  const pending = pendingEntry?.value as PendingDashboardPositions | undefined;
  if (pending && isValidPositionsRecord(pending.positions)) {
    return pending.positions;
  }
  if (isValidPositionsRecord(storedEntry?.value)) {
    return storedEntry.value;
  }
  return null;
}

export async function getStoredDashboardPositions(): Promise<Record<string, number> | null> {
  const stored = await getMetaValue<Record<string, number> | null>(DASHBOARD_POSITIONS_META_KEY);
  return isValidPositionsRecord(stored) ? stored : null;
}

export async function saveDashboardPositions(positions: Record<string, number>): Promise<void> {
  await saveMetaValue(DASHBOARD_POSITIONS_META_KEY, { ...positions });
}

export async function getPendingDashboardPositions(): Promise<PendingDashboardPositions | null> {
  const stored = await getMetaValue<PendingDashboardPositions | null>(
    PENDING_DASHBOARD_POSITIONS_META_KEY,
  );
  if (
    !stored ||
    typeof stored !== "object" ||
    !stored.positions ||
    typeof stored.positions !== "object" ||
    Array.isArray(stored.positions)
  ) {
    return null;
  }
  return stored;
}

export async function savePendingDashboardPositions(
  positions: Record<string, number>,
): Promise<PendingDashboardPositions> {
  const record: PendingDashboardPositions = {
    positions: { ...positions },
    updatedAt: (Reflect.construct(Date, []) as Date).toISOString(),
  };
  await saveMetaValue(PENDING_DASHBOARD_POSITIONS_META_KEY, record);
  return record;
}

export async function clearPendingDashboardPositions(): Promise<void> {
  await withDbRecovery(async (db) => {
    await db.meta.delete(PENDING_DASHBOARD_POSITIONS_META_KEY);
  });
}
