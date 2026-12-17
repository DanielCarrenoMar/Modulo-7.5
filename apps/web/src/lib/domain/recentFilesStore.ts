import { createLocalStorageStore } from "../sync/localStorageStore.ts";

const RECENT_FILES_STORAGE_KEY = "modulo7:recent-files";
export const MAX_RECENT_FILES = 4;

export interface RecentFileEntry {
  fileId: number;
  courseId: number;
  displayName: string;
  courseName?: string;
  openedAt: string;
}

export interface RecordRecentFileInput {
  fileId: number;
  courseId: number;
  displayName: string;
  courseName?: string;
  openedAt?: string;
}

const EMPTY_RECENT_FILES: readonly RecentFileEntry[] = [];

function normalizeRecentFileEntry(raw: unknown): RecentFileEntry | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const candidate = raw as Record<string, unknown>;
  const fileId = typeof candidate.fileId === "number" ? candidate.fileId : Number.NaN;
  const courseId = typeof candidate.courseId === "number" ? candidate.courseId : Number.NaN;
  const displayName = typeof candidate.displayName === "string" ? candidate.displayName.trim() : "";
  const courseName =
    typeof candidate.courseName === "string" && candidate.courseName.trim().length > 0
      ? candidate.courseName.trim()
      : undefined;
  const openedAt =
    typeof candidate.openedAt === "string" && candidate.openedAt.trim().length > 0
      ? candidate.openedAt.trim()
      : "";

  if (!Number.isFinite(fileId) || !Number.isFinite(courseId) || !displayName || !openedAt) {
    return null;
  }

  return courseName
    ? { fileId, courseId, displayName, courseName, openedAt }
    : { fileId, courseId, displayName, openedAt };
}

export function normalizeRecentFiles(rawList: unknown): readonly RecentFileEntry[] {
  if (!Array.isArray(rawList)) {
    return EMPTY_RECENT_FILES;
  }

  const byFileId = new Map<number, RecentFileEntry>();
  for (const item of rawList) {
    const entry = normalizeRecentFileEntry(item);
    if (!entry) {
      continue;
    }
    const existing = byFileId.get(entry.fileId);
    if (!existing) {
      byFileId.set(entry.fileId, entry);
      continue;
    }
    const existingMs = Date.parse(existing.openedAt);
    const nextMs = Date.parse(entry.openedAt);
    const isNewer =
      Number.isFinite(nextMs) && Number.isFinite(existingMs)
        ? nextMs > existingMs
        : entry.openedAt > existing.openedAt;
    if (isNewer) {
      byFileId.set(entry.fileId, entry);
    }
  }

  const normalized = Array.from(byFileId.values())
    .sort((a, b) => {
      const aMs = Date.parse(a.openedAt);
      const bMs = Date.parse(b.openedAt);
      if (Number.isFinite(aMs) && Number.isFinite(bMs) && aMs !== bMs) {
        return bMs - aMs;
      }
      return b.openedAt.localeCompare(a.openedAt);
    })
    .slice(0, MAX_RECENT_FILES);

  return normalized.length > 0 ? normalized : EMPTY_RECENT_FILES;
}

export function mergeRecentFiles(
  local: readonly RecentFileEntry[],
  remote: readonly RecentFileEntry[],
): readonly RecentFileEntry[] {
  return normalizeRecentFiles([...local, ...remote]);
}

export function areRecentFilesEqual(
  a: readonly RecentFileEntry[],
  b: readonly RecentFileEntry[],
): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (
      !left ||
      !right ||
      left.fileId !== right.fileId ||
      left.courseId !== right.courseId ||
      left.displayName !== right.displayName ||
      left.courseName !== right.courseName ||
      left.openedAt !== right.openedAt
    ) {
      return false;
    }
  }
  return true;
}

function parseRecentFiles(raw: string | null): readonly RecentFileEntry[] {
  if (!raw) {
    return EMPTY_RECENT_FILES;
  }
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    return EMPTY_RECENT_FILES;
  }

  const seenFileIds = new Set<number>();
  const normalized: RecentFileEntry[] = [];
  for (const item of parsed) {
    const entry = normalizeRecentFileEntry(item);
    if (!entry || seenFileIds.has(entry.fileId)) {
      continue;
    }
    seenFileIds.add(entry.fileId);
    normalized.push(entry);
    if (normalized.length >= MAX_RECENT_FILES) {
      break;
    }
  }

  return normalized.length > 0 ? normalized : EMPTY_RECENT_FILES;
}

const recentFilesStore = createLocalStorageStore<readonly RecentFileEntry[]>({
  key: RECENT_FILES_STORAGE_KEY,
  fallback: EMPTY_RECENT_FILES,
  parse: parseRecentFiles,
  serialize: (value) => (value.length > 0 ? JSON.stringify(value) : null),
});

export function getRecentFiles(): readonly RecentFileEntry[] {
  return recentFilesStore.getSnapshot();
}

export function recordRecentFile(input: RecordRecentFileInput): void {
  const displayName = input.displayName.trim();
  if (!Number.isFinite(input.fileId) || !Number.isFinite(input.courseId) || !displayName) {
    return;
  }

  const current = recentFilesStore.getSnapshot();
  const existing = current.find((entry) => entry.fileId === input.fileId);
  const trimmedCourseName = input.courseName?.trim();
  const courseName =
    trimmedCourseName && trimmedCourseName.length > 0 ? trimmedCourseName : existing?.courseName;
  const openedAt =
    input.openedAt && input.openedAt.trim().length > 0
      ? input.openedAt.trim()
      : (Reflect.construct(Date, []) as Date).toISOString();

  const nextEntry: RecentFileEntry = courseName
    ? {
        fileId: input.fileId,
        courseId: input.courseId,
        displayName,
        courseName,
        openedAt,
      }
    : {
        fileId: input.fileId,
        courseId: input.courseId,
        displayName,
        openedAt,
      };

  const remaining = current.filter((entry) => entry.fileId !== input.fileId);
  const next = [nextEntry, ...remaining].slice(0, MAX_RECENT_FILES);
  recentFilesStore.set(next);
}

export function setRecentFiles(entries: readonly RecentFileEntry[]): void {
  const normalized = normalizeRecentFiles(entries);
  if (normalized.length === 0) {
    recentFilesStore.clear();
  } else {
    recentFilesStore.set(normalized);
  }
}

export function clearRecentFiles(): void {
  recentFilesStore.clear();
}

export function useRecentFiles(): readonly RecentFileEntry[] {
  return recentFilesStore.useStoreValue();
}
