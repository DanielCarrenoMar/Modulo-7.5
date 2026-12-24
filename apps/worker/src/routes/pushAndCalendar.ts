import {
  customEventsToCalendarEvents,
  generateIcsCalendar,
  isActiveCustomEvent,
  mergeCustomCalendarEvents,
  parseCustomEventIdFromUid,
  type CanvasAssignment,
  type CanvasCourse,
  type CanvasFile,
  type CustomCalendarEvent,
  type PushPreferences,
  type WebPushSubscriptionPayload,
} from "@modulo7/shared";
import { Hono, type Context } from "hono";
import type { WorkerHonoEnv } from "../appEnv.ts";
import type {
  StoredCourseAbsenceEntry,
  StoredGlobalState,
  StoredRecentFileEntry,
  StoredUserRecord,
  WorkerStore,
} from "../db/repositories.ts";
import { resolveCanvasOrigin, type WebPushDispatchMessage, type WorkerEnv } from "../env.ts";
import { requireCanvasAuth, requireStore } from "../middleware.ts";
import { decryptCanvasToken, encryptCanvasToken } from "../security/tokenCrypto.ts";
import { fetchCanvasJsonResult } from "../services/canvasUpstream.ts";
import {
  buildAssignmentPushMessages,
  detectAssignmentUpdates,
} from "../services/assignmentMonitor.ts";
import {
  buildFilePushMessages,
  detectFileUpdates,
  type CourseCanvasFile,
} from "../services/fileMonitor.ts";
import { detectDueReminders, detectGradeUpdates } from "../services/gradeMonitor.ts";
import { validateWebPushSubscription, WebPushDeliveryError } from "../services/webPush.ts";

const LAST_SEEN_THROTTLE_MS = 24 * 60 * 60 * 1000;

function resolveNextLastSeenAt(previousLastSeenAt: string | null, nowMs: number): string {
  const nowIso = Reflect.construct(Date, [nowMs]).toISOString();
  if (!previousLastSeenAt) {
    return nowIso;
  }
  const prevMs = Date.parse(previousLastSeenAt);
  if (Number.isNaN(prevMs) || nowMs - prevMs >= LAST_SEEN_THROTTLE_MS) {
    return nowIso;
  }
  return previousLastSeenAt;
}

const DEFAULT_PREFERENCES: PushPreferences = {
  gradeNotificationsEnabled: false,
  assignmentNotificationsEnabled: false,
  fileNotificationsEnabled: false,
  remindersEnabled: false,
  reminderWindowsHours: [168, 72, 24],
  calendarFeedEnabled: false,
  messageNotificationsEnabled: false,
};

function generateOpaqueFeedToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let hex = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

function mergeUniqueEventUids(existing: readonly string[], incoming?: readonly string[]): string[] {
  const merged = new Set<string>();
  for (const uid of existing) {
    if (
      typeof uid === "string" &&
      uid.trim().length > 0 &&
      parseCustomEventIdFromUid(uid) === null
    ) {
      merged.add(uid);
    }
  }
  if (Array.isArray(incoming)) {
    for (const uid of incoming) {
      if (
        typeof uid === "string" &&
        uid.trim().length > 0 &&
        parseCustomEventIdFromUid(uid) === null
      ) {
        merged.add(uid);
      }
    }
  }
  return Array.from(merged);
}

function normalizePreferences(
  input: Partial<PushPreferences> | undefined,
  fallback: PushPreferences = DEFAULT_PREFERENCES,
): PushPreferences {
  const windows = input?.reminderWindowsHours ?? fallback.reminderWindowsHours;
  return {
    gradeNotificationsEnabled:
      input?.gradeNotificationsEnabled ?? fallback.gradeNotificationsEnabled,
    assignmentNotificationsEnabled:
      input?.assignmentNotificationsEnabled ?? fallback.assignmentNotificationsEnabled ?? false,
    fileNotificationsEnabled:
      input?.fileNotificationsEnabled ?? fallback.fileNotificationsEnabled ?? false,
    remindersEnabled: input?.remindersEnabled ?? fallback.remindersEnabled,
    reminderWindowsHours: Array.isArray(windows)
      ? windows.filter((value) => typeof value === "number" && Number.isFinite(value) && value > 0)
      : [],
    calendarFeedEnabled: input?.calendarFeedEnabled ?? fallback.calendarFeedEnabled,
    messageNotificationsEnabled:
      input?.messageNotificationsEnabled ?? fallback.messageNotificationsEnabled ?? false,
  };
}

function wantsCanvasMonitoring(preferences: PushPreferences): boolean {
  return Boolean(
    preferences.gradeNotificationsEnabled ||
    preferences.assignmentNotificationsEnabled ||
    preferences.fileNotificationsEnabled,
  );
}

async function resolveMonitoringTokenUpdate(
  preferences: PushPreferences,
  pat: string,
  userId: string,
  existingEncryptedToken: string | null | undefined,
  encryptionKey: string | undefined,
): Promise<string | null> {
  if (!wantsCanvasMonitoring(preferences)) {
    return null;
  }
  if (!encryptionKey) {
    return existingEncryptedToken ?? null;
  }
  return encryptCanvasToken(pat, encryptionKey, userId);
}

function normalizeExpandedModules(input: unknown): Record<string, number[]> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {};
  }
  const normalized: Record<string, number[]> = {};
  for (const [courseKey, moduleIds] of Object.entries(input)) {
    const courseId = Number(courseKey);
    if (courseKey.trim() === "" || !Number.isFinite(courseId) || !Array.isArray(moduleIds)) {
      continue;
    }
    const uniqueIds = Array.from(
      new Set(
        moduleIds.filter((id): id is number => typeof id === "number" && Number.isFinite(id)),
      ),
    );
    if (uniqueIds.length > 0) {
      normalized[String(courseId)] = uniqueIds;
    }
  }
  return normalized;
}

const MAX_STORED_RECENT_FILES = 4;

function normalizeRecentFiles(input: unknown): StoredRecentFileEntry[] {
  if (!Array.isArray(input)) {
    return [];
  }
  const byFileId = new Map<number, StoredRecentFileEntry>();
  for (const item of input) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      continue;
    }
    const candidate = item as Record<string, unknown>;
    const fileId = typeof candidate.fileId === "number" ? candidate.fileId : Number.NaN;
    const courseId = typeof candidate.courseId === "number" ? candidate.courseId : Number.NaN;
    const displayName =
      typeof candidate.displayName === "string" ? candidate.displayName.trim() : "";
    const courseName =
      typeof candidate.courseName === "string" && candidate.courseName.trim().length > 0
        ? candidate.courseName.trim()
        : undefined;
    const openedAt =
      typeof candidate.openedAt === "string" && candidate.openedAt.trim().length > 0
        ? candidate.openedAt.trim()
        : "";

    if (!Number.isFinite(fileId) || !Number.isFinite(courseId) || !displayName || !openedAt) {
      continue;
    }

    const entry: StoredRecentFileEntry = courseName
      ? { fileId, courseId, displayName, courseName, openedAt }
      : { fileId, courseId, displayName, openedAt };

    const existing = byFileId.get(fileId);
    if (!existing) {
      byFileId.set(fileId, entry);
      continue;
    }
    const existingMs = Date.parse(existing.openedAt);
    const nextMs = Date.parse(entry.openedAt);
    const isNewer =
      Number.isFinite(nextMs) && Number.isFinite(existingMs)
        ? nextMs > existingMs
        : entry.openedAt > existing.openedAt;
    if (isNewer) {
      byFileId.set(fileId, entry);
    }
  }

  return Array.from(byFileId.values())
    .sort((a, b) => {
      const aMs = Date.parse(a.openedAt);
      const bMs = Date.parse(b.openedAt);
      if (Number.isFinite(aMs) && Number.isFinite(bMs) && aMs !== bMs) {
        return bMs - aMs;
      }
      return b.openedAt.localeCompare(a.openedAt);
    })
    .slice(0, MAX_STORED_RECENT_FILES);
}

function normalizeCourseAbsences(input: unknown): Record<string, StoredCourseAbsenceEntry> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {};
  }
  const normalized: Record<string, StoredCourseAbsenceEntry> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!/^\d+$/.test(key) || Number(key) <= 0) {
      continue;
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      continue;
    }
    const candidate = value as { count?: unknown; updatedAt?: unknown };
    const count =
      typeof candidate.count === "number" && Number.isFinite(candidate.count)
        ? Math.max(0, Math.floor(candidate.count))
        : Number.NaN;
    const updatedAt =
      typeof candidate.updatedAt === "string" && candidate.updatedAt.trim().length > 0
        ? candidate.updatedAt.trim()
        : "";
    if (!Number.isFinite(count) || !updatedAt || Number.isNaN(Date.parse(updatedAt))) {
      continue;
    }
    normalized[key] = { count, updatedAt };
  }
  return normalized;
}

function normalizeGlobalState(input: unknown): StoredGlobalState {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { expandedModules: {}, recentFiles: [] };
  }
  const raw = input as {
    expandedModules?: unknown;
    recentFiles?: unknown;
    courseAbsences?: unknown;
  };
  const courseAbsences = normalizeCourseAbsences(raw.courseAbsences);
  return {
    expandedModules: normalizeExpandedModules(raw.expandedModules),
    recentFiles: normalizeRecentFiles(raw.recentFiles),
    ...(Object.keys(courseAbsences).length > 0 ? { courseAbsences } : {}),
  };
}

export const pushAndCalendarRoutes = new Hono<WorkerHonoEnv>();

pushAndCalendarRoutes.post("/push/subscribe", requireStore, requireCanvasAuth, async (c) => {
  const store = c.get("store")!;
  const auth = c.get("canvasAuth");
  const nowMs = c.get("nowMs");

  let body: {
    subscription?: WebPushSubscriptionPayload | null;
    preferences?: Partial<PushPreferences>;
    courseColors?: Record<number, string>;
    customEvents?: CustomCalendarEvent[];
    deletedEventUids?: string[];
    globalState?: StoredGlobalState;
  };
  try {
    body = await c.req.json<typeof body>();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  if (body.subscription !== undefined && body.subscription !== null) {
    const subscriptionValidation = validateWebPushSubscription(body.subscription);
    if (!subscriptionValidation.ok) {
      return c.json({ error: subscriptionValidation.error }, 400);
    }
  }

  const [existing, existingCustomEvents, existingDeletedUids] = await Promise.all([
    store.getUserById(auth.userId),
    store.getCalendarEvents(auth.userId),
    store.getDeletedCanvasEventUids(auth.userId),
  ]);
  const preferences = normalizePreferences(body.preferences, existing?.preferences);

  const feedToken = preferences.calendarFeedEnabled
    ? (existing?.feedToken ?? generateOpaqueFeedToken())
    : null;
  const deletedEventUids = mergeUniqueEventUids(existingDeletedUids, body.deletedEventUids);
  const customEvents = mergeCustomCalendarEvents(existingCustomEvents, body.customEvents);
  const nowIso = Reflect.construct(Date, [nowMs]).toISOString();

  const encryptedCanvasToken = await resolveMonitoringTokenUpdate(
    preferences,
    auth.pat,
    auth.userId,
    existing?.encryptedCanvasToken,
    c.env.TOKEN_ENCRYPTION_KEY,
  );
  const gradesSeededAt = preferences.gradeNotificationsEnabled
    ? (existing?.gradesSeededAt ?? null)
    : null;
  const assignmentsSeededAt = preferences.assignmentNotificationsEnabled
    ? (existing?.assignmentsSeededAt ?? null)
    : null;
  const filesSeededAt = preferences.fileNotificationsEnabled
    ? (existing?.filesSeededAt ?? null)
    : null;

  const record: StoredUserRecord = {
    userId: auth.userId,
    subscription:
      body.subscription !== undefined ? body.subscription : (existing?.subscription ?? null),
    preferences,
    feedToken,
    courseColors: body.courseColors ?? existing?.courseColors ?? {},
    customEvents: existing?.customEvents ?? [],
    deletedEventUids: existing?.deletedEventUids ?? [],
    lastSeenAt: resolveNextLastSeenAt(existing?.lastSeenAt ?? null, nowMs),
    lastSeenActivityAt: existing?.lastSeenActivityAt ?? null,
    globalState:
      body.globalState !== undefined
        ? normalizeGlobalState(body.globalState)
        : (existing?.globalState ?? { expandedModules: {}, recentFiles: [] }),
    encryptedCanvasToken,
    gradesSeededAt,
    assignmentsSeededAt,
    filesSeededAt,
    updatedAt: nowIso,
  };

  await store.upsertUser(record);
  await Promise.all([
    store.upsertCalendarEvents(auth.userId, customEvents, nowIso),
    store.addDeletedCanvasEventUids(auth.userId, deletedEventUids, nowIso),
    ...(!preferences.gradeNotificationsEnabled ? [store.clearGradeStates(auth.userId)] : []),
    ...(!preferences.assignmentNotificationsEnabled
      ? [store.clearAssignmentStates(auth.userId)]
      : []),
    ...(!preferences.fileNotificationsEnabled ? [store.clearFileStates(auth.userId)] : []),
  ]);
  const storedCustomEvents = await store.getCalendarEvents(auth.userId);
  return c.json({
    ok: true,
    enabled: true,
    feedToken,
    preferences,
    deletedEventUids,
    customEvents: storedCustomEvents,
  });
});

pushAndCalendarRoutes.get("/push/preferences", requireStore, requireCanvasAuth, async (c) => {
  const store = c.get("store")!;
  const auth = c.get("canvasAuth");

  const existing = await store.getUserById(auth.userId);
  if (!existing) {
    return c.json({
      ok: true,
      enabled: false,
      subscribed: false,
      feedToken: null,
      preferences: DEFAULT_PREFERENCES,
    });
  }

  const preferences = normalizePreferences(existing.preferences);
  return c.json({
    ok: true,
    enabled: true,
    subscribed: Boolean(existing.subscription),
    feedToken: preferences.calendarFeedEnabled ? existing.feedToken : null,
    preferences,
  });
});

pushAndCalendarRoutes.patch("/push/preferences", requireStore, requireCanvasAuth, async (c) => {
  const store = c.get("store")!;
  const auth = c.get("canvasAuth");
  const nowMs = c.get("nowMs");

  let body: Partial<PushPreferences>;
  try {
    body = await c.req.json<Partial<PushPreferences>>();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  const existing = await store.getUserById(auth.userId);
  if (!existing) {
    return c.json({ error: "Server sync is not enabled for this user" }, 404);
  }

  const preferences = normalizePreferences(body, existing.preferences);
  const feedToken = preferences.calendarFeedEnabled
    ? (existing.feedToken ?? generateOpaqueFeedToken())
    : null;

  const encryptedCanvasToken = await resolveMonitoringTokenUpdate(
    preferences,
    auth.pat,
    auth.userId,
    existing.encryptedCanvasToken,
    c.env.TOKEN_ENCRYPTION_KEY,
  );
  const gradesSeededAt = preferences.gradeNotificationsEnabled
    ? (existing.gradesSeededAt ?? null)
    : null;
  const assignmentsSeededAt = preferences.assignmentNotificationsEnabled
    ? (existing.assignmentsSeededAt ?? null)
    : null;
  const filesSeededAt = preferences.fileNotificationsEnabled
    ? (existing.filesSeededAt ?? null)
    : null;

  const record: StoredUserRecord = {
    userId: auth.userId,
    subscription: existing.subscription,
    preferences,
    feedToken,
    courseColors: existing.courseColors,
    customEvents: existing.customEvents,
    deletedEventUids: mergeUniqueEventUids(existing.deletedEventUids),
    lastSeenAt: resolveNextLastSeenAt(existing.lastSeenAt, nowMs),
    lastSeenActivityAt: existing.lastSeenActivityAt,
    globalState: existing.globalState ?? { expandedModules: {}, recentFiles: [] },
    encryptedCanvasToken,
    gradesSeededAt,
    assignmentsSeededAt,
    filesSeededAt,
    updatedAt: Reflect.construct(Date, [nowMs]).toISOString(),
  };

  await store.upsertUser(record);
  await Promise.all([
    ...(!preferences.gradeNotificationsEnabled ? [store.clearGradeStates(auth.userId)] : []),
    ...(!preferences.assignmentNotificationsEnabled
      ? [store.clearAssignmentStates(auth.userId)]
      : []),
    ...(!preferences.fileNotificationsEnabled ? [store.clearFileStates(auth.userId)] : []),
  ]);
  return c.json({ ok: true, enabled: true, feedToken, preferences });
});

pushAndCalendarRoutes.get("/server-sync", requireStore, requireCanvasAuth, async (c) => {
  const store = c.get("store")!;
  const auth = c.get("canvasAuth");
  const nowMs = c.get("nowMs");

  const existing = await store.getUserById(auth.userId);
  if (!existing) {
    return c.json({
      ok: true,
      enabled: false,
      updatedAt: null,
      lastSeenAt: null,
      lastSeenActivityAt: null,
      subscribed: false,
      feedToken: null,
      preferences: DEFAULT_PREFERENCES,
      stats: {
        deletedEventUidsCount: 0,
        customEventsCount: 0,
        gradeStatesCount: 0,
        sentRemindersCount: 0,
      },
    });
  }

  const preferences = normalizePreferences(existing.preferences);
  const nextLastSeenAt = resolveNextLastSeenAt(existing.lastSeenAt, nowMs);
  const needsTokenRefresh =
    wantsCanvasMonitoring(preferences) &&
    Boolean(c.env.TOKEN_ENCRYPTION_KEY) &&
    !existing.encryptedCanvasToken;
  let currentUpdatedAt = existing.updatedAt;
  if (nextLastSeenAt !== existing.lastSeenAt || needsTokenRefresh) {
    currentUpdatedAt = Reflect.construct(Date, [nowMs]).toISOString();
    const refreshedToken = needsTokenRefresh
      ? await resolveMonitoringTokenUpdate(
          preferences,
          auth.pat,
          auth.userId,
          existing.encryptedCanvasToken,
          c.env.TOKEN_ENCRYPTION_KEY,
        )
      : (existing.encryptedCanvasToken ?? null);
    await store.upsertUser({
      ...existing,
      lastSeenAt: nextLastSeenAt,
      encryptedCanvasToken: refreshedToken,
      updatedAt: currentUpdatedAt,
    });
  }

  const [gradeStates, sentReminderKeys, customEvents, deletedEventUids] = await Promise.all([
    store.getGradeStates(auth.userId),
    store.getSentReminderKeys(auth.userId),
    store.getCalendarEvents(auth.userId),
    store.getDeletedCanvasEventUids(auth.userId),
  ]);

  return c.json({
    ok: true,
    enabled: true,
    updatedAt: currentUpdatedAt,
    lastSeenAt: nextLastSeenAt,
    lastSeenActivityAt: existing.lastSeenActivityAt,
    subscribed: Boolean(existing.subscription),
    feedToken: preferences.calendarFeedEnabled ? existing.feedToken : null,
    preferences,
    stats: {
      deletedEventUidsCount: mergeUniqueEventUids(deletedEventUids).length,
      customEventsCount: customEvents.filter(isActiveCustomEvent).length,
      gradeStatesCount: gradeStates.length,
      sentRemindersCount: sentReminderKeys.length,
    },
  });
});

pushAndCalendarRoutes.put("/activity/last-seen", requireStore, requireCanvasAuth, async (c) => {
  const store = c.get("store")!;
  const auth = c.get("canvasAuth");
  const nowMs = c.get("nowMs");

  let body: { lastSeenActivityAt?: unknown };
  try {
    body = await c.req.json<{ lastSeenActivityAt?: unknown }>();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  if (
    typeof body.lastSeenActivityAt !== "string" ||
    body.lastSeenActivityAt.trim().length === 0 ||
    Number.isNaN(Date.parse(body.lastSeenActivityAt))
  ) {
    return c.json({ error: "Invalid lastSeenActivityAt timestamp" }, 400);
  }

  const existing = await store.getUserById(auth.userId);
  if (!existing) {
    return c.json({ error: "Server sync is not enabled for this user" }, 404);
  }

  const nextLastSeenActivityAt = body.lastSeenActivityAt.trim();
  await store.upsertUser({
    ...existing,
    lastSeenAt: resolveNextLastSeenAt(existing.lastSeenAt, nowMs),
    lastSeenActivityAt: nextLastSeenActivityAt,
    updatedAt: Reflect.construct(Date, [nowMs]).toISOString(),
  });

  return c.json({ ok: true, lastSeenActivityAt: nextLastSeenActivityAt });
});

pushAndCalendarRoutes.get("/global-state", requireStore, requireCanvasAuth, async (c) => {
  const store = c.get("store")!;
  const auth = c.get("canvasAuth");
  const nowMs = c.get("nowMs");

  const existing = await store.getUserById(auth.userId);
  if (!existing) {
    return c.json({
      ok: true,
      synced: false,
      state: { expandedModules: {}, recentFiles: [] },
    });
  }

  const nextLastSeenAt = resolveNextLastSeenAt(existing.lastSeenAt, nowMs);
  if (nextLastSeenAt !== existing.lastSeenAt) {
    await store.upsertUser({
      ...existing,
      lastSeenAt: nextLastSeenAt,
      updatedAt: Reflect.construct(Date, [nowMs]).toISOString(),
    });
  }

  return c.json({
    ok: true,
    synced: true,
    state: normalizeGlobalState(existing.globalState),
  });
});

pushAndCalendarRoutes.put("/global-state", requireStore, requireCanvasAuth, async (c) => {
  const store = c.get("store")!;
  const auth = c.get("canvasAuth");
  const nowMs = c.get("nowMs");

  let body: { state?: unknown };
  try {
    body = await c.req.json<{ state?: unknown }>();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  if (!body.state || typeof body.state !== "object" || Array.isArray(body.state)) {
    return c.json({ error: "Invalid global state payload" }, 400);
  }

  const stateObj = body.state as { expandedModules?: unknown; recentFiles?: unknown };
  if (
    stateObj.expandedModules !== undefined &&
    (stateObj.expandedModules === null ||
      typeof stateObj.expandedModules !== "object" ||
      Array.isArray(stateObj.expandedModules))
  ) {
    return c.json({ error: "Invalid expandedModules map" }, 400);
  }
  if (stateObj.recentFiles !== undefined && !Array.isArray(stateObj.recentFiles)) {
    return c.json({ error: "Invalid recentFiles list" }, 400);
  }

  const existing = await store.getUserById(auth.userId);
  if (!existing) {
    return c.json({ error: "Server sync is not enabled for this user" }, 404);
  }

  const normalizedIncoming = normalizeGlobalState(body.state);
  const rawStateObj =
    body.state && typeof body.state === "object" && !Array.isArray(body.state)
      ? (body.state as Record<string, unknown>)
      : null;
  const nextCourseAbsences =
    rawStateObj && "courseAbsences" in rawStateObj
      ? normalizeCourseAbsences(rawStateObj.courseAbsences)
      : normalizeCourseAbsences(existing.globalState?.courseAbsences);
  const state: StoredGlobalState = {
    expandedModules:
      rawStateObj && "expandedModules" in rawStateObj
        ? normalizedIncoming.expandedModules
        : normalizeExpandedModules(existing.globalState?.expandedModules),
    recentFiles:
      rawStateObj && "recentFiles" in rawStateObj
        ? normalizedIncoming.recentFiles
        : normalizeRecentFiles(existing.globalState?.recentFiles),
    ...(Object.keys(nextCourseAbsences).length > 0 ? { courseAbsences: nextCourseAbsences } : {}),
  };
  await store.upsertUser({
    ...existing,
    globalState: state,
    lastSeenAt: resolveNextLastSeenAt(existing.lastSeenAt, nowMs),
    updatedAt: Reflect.construct(Date, [nowMs]).toISOString(),
  });

  return c.json({ ok: true, synced: true, state });
});

const deleteServerSyncHandler = async (c: Context<WorkerHonoEnv>) => {
  const store = c.get("store")!;
  const auth = c.get("canvasAuth");
  await store.deleteUser(auth.userId);
  return c.json({ ok: true, deleted: true });
};

pushAndCalendarRoutes.delete(
  "/server-sync",
  requireStore,
  requireCanvasAuth,
  deleteServerSyncHandler,
);

pushAndCalendarRoutes.delete(
  "/push/subscribe",
  requireStore,
  requireCanvasAuth,
  deleteServerSyncHandler,
);

pushAndCalendarRoutes.get("/calendar/events", requireStore, requireCanvasAuth, async (c) => {
  const store = c.get("store")!;
  const auth = c.get("canvasAuth");
  const nowMs = c.get("nowMs");

  const existing = await store.getUserById(auth.userId);
  if (!existing) {
    return c.json({
      ok: true,
      synced: false,
      deletedEventUids: [],
      customEvents: [],
      lastSeenActivityAt: null,
    });
  }

  const nextLastSeenAt = resolveNextLastSeenAt(existing.lastSeenAt, nowMs);
  if (nextLastSeenAt !== existing.lastSeenAt) {
    await store.upsertUser({
      ...existing,
      lastSeenAt: nextLastSeenAt,
      updatedAt: Reflect.construct(Date, [nowMs]).toISOString(),
    });
  }

  const [customEvents, deletedEventUids] = await Promise.all([
    store.getCalendarEvents(auth.userId),
    store.getDeletedCanvasEventUids(auth.userId),
  ]);

  return c.json({
    ok: true,
    synced: true,
    deletedEventUids: mergeUniqueEventUids(deletedEventUids),
    customEvents,
    lastSeenActivityAt: existing.lastSeenActivityAt,
  });
});

pushAndCalendarRoutes.put("/calendar/events", requireStore, requireCanvasAuth, async (c) => {
  const store = c.get("store")!;
  const auth = c.get("canvasAuth");
  const nowMs = c.get("nowMs");

  let body: {
    customEvents?: CustomCalendarEvent[];
    courseColors?: Record<number, string>;
    deletedEventUids?: string[];
  };
  try {
    body = await c.req.json<typeof body>();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  const existing = await store.getUserById(auth.userId);
  if (!existing) {
    return c.json({ error: "Sync is not enabled for this user" }, 404);
  }

  const nowIso = Reflect.construct(Date, [nowMs]).toISOString();
  const [existingCustomEvents, existingDeletedUids] = await Promise.all([
    store.getCalendarEvents(auth.userId),
    store.getDeletedCanvasEventUids(auth.userId),
  ]);

  const deletedEventUids = mergeUniqueEventUids(existingDeletedUids, body.deletedEventUids);
  const mergedCustomEvents = mergeCustomCalendarEvents(existingCustomEvents, body.customEvents);
  const nextLastSeenAt = resolveNextLastSeenAt(existing.lastSeenAt, nowMs);

  await Promise.all([
    store.upsertCalendarEvents(auth.userId, mergedCustomEvents, nowIso),
    store.addDeletedCanvasEventUids(auth.userId, deletedEventUids, nowIso),
    ...(body.courseColors !== undefined || nextLastSeenAt !== existing.lastSeenAt
      ? [
          store.upsertUser({
            ...existing,
            courseColors: body.courseColors ?? existing.courseColors,
            lastSeenAt: nextLastSeenAt,
            updatedAt: nowIso,
          }),
        ]
      : []),
  ]);

  const finalCustomEvents = await store.getCalendarEvents(auth.userId);
  return c.json({ ok: true, deletedEventUids, customEvents: finalCustomEvents });
});

pushAndCalendarRoutes.delete("/calendar/events", requireStore, requireCanvasAuth, async (c) => {
  const store = c.get("store")!;
  const auth = c.get("canvasAuth");

  const existing = await store.getUserById(auth.userId);
  if (!existing) {
    return c.json({ ok: true, deleted: false });
  }

  await store.clearCalendarEventsData(auth.userId);
  return c.json({ ok: true, deleted: true });
});

pushAndCalendarRoutes.delete(
  "/calendar/events/:uid",
  requireStore,
  requireCanvasAuth,
  async (c) => {
    const store = c.get("store")!;
    const auth = c.get("canvasAuth");
    const nowMs = c.get("nowMs");
    const uid = c.req.param("uid");

    const existing = await store.getUserById(auth.userId);
    if (!existing) {
      return c.json({ ok: true, uid });
    }

    const nowIso = Reflect.construct(Date, [nowMs]).toISOString();
    const customEventId = parseCustomEventIdFromUid(uid);

    if (customEventId !== null) {
      await store.softDeleteCalendarEvent(auth.userId, customEventId, nowIso);
      return c.json({ ok: true, uid });
    }

    await store.addDeletedCanvasEventUids(auth.userId, [uid], nowIso);
    return c.json({ ok: true, uid });
  },
);

pushAndCalendarRoutes.on(
  ["GET", "HEAD"],
  "/calendar/:feedFile{.+\\.ics}",
  requireStore,
  async (c) => {
    const store = c.get("store")!;
    const nowMs = c.get("nowMs");
    const feedFile = c.req.param("feedFile");
    const feedToken = feedFile.slice(0, -4);

    const user = await store.getUserByFeedToken(feedToken);
    if (!user || !user.preferences.calendarFeedEnabled) {
      return c.json({ error: "Calendar feed not found" }, 404);
    }

    const headers = {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="modulo7.ics"',
      "Cache-Control": "private, max-age=300",
    };

    if (c.req.method.toUpperCase() === "HEAD") {
      return c.newResponse(null, { status: 200, headers });
    }

    const [storedCustomEvents, storedDeletedUids] = await Promise.all([
      store.getCalendarEvents(user.userId),
      store.getDeletedCanvasEventUids(user.userId),
    ]);
    const deletedUids = new Set(storedDeletedUids);
    const customEvents = customEventsToCalendarEvents(storedCustomEvents, {
      now: nowMs,
      courseColorById: user.courseColors,
    }).filter((event) => !deletedUids.has(event.uid));

    const icsContent = generateIcsCalendar(customEvents, {
      calendarName: "Modulo 7.5",
      now: nowMs,
    });

    return c.newResponse(icsContent, {
      status: 200,
      headers,
    });
  },
);

async function dispatchPushSafely(
  store: WorkerStore,
  user: StoredUserRecord,
  message: WebPushDispatchMessage,
  sendWebPush: (message: WebPushDispatchMessage) => Promise<void>,
  nowIso: string,
): Promise<{ delivered: boolean; subscriptionExpired: boolean }> {
  try {
    await sendWebPush(message);
    return { delivered: true, subscriptionExpired: false };
  } catch (error) {
    if (error instanceof WebPushDeliveryError && (error.status === 404 || error.status === 410)) {
      await store.upsertUser({
        ...user,
        subscription: null,
        updatedAt: nowIso,
      });
      return { delivered: false, subscriptionExpired: true };
    }
    return { delivered: false, subscriptionExpired: false };
  }
}

export async function runScheduledNotifications(
  env: WorkerEnv,
  store: WorkerStore,
  fetchImpl: typeof fetch,
  sendWebPush: (message: WebPushDispatchMessage) => Promise<void>,
  nowMs: number,
): Promise<void> {
  const users = await store.listActiveUsers();
  const nowIso = Reflect.construct(Date, [nowMs]).toISOString();
  const canvasOrigin = resolveCanvasOrigin(env);

  for (const initialUser of users) {
    let currentUser = initialUser;
    if (!currentUser.subscription) {
      continue;
    }

    const preferences = normalizePreferences(currentUser.preferences);
    if (preferences.remindersEnabled) {
      const storedCustomEvents = await store.getCalendarEvents(currentUser.userId);
      const customEvents = customEventsToCalendarEvents(storedCustomEvents, {
        now: nowMs,
        courseColorById: currentUser.courseColors,
      });

      const sentKeys = await store.getSentReminderKeys(currentUser.userId);
      const reminders = detectDueReminders(customEvents, sentKeys, {
        now: nowMs,
        remindersEnabled: true,
        reminderWindowsHours: preferences.reminderWindowsHours,
      });

      const sentReminderKeys: string[] = [];
      for (const reminder of reminders) {
        if (!currentUser.subscription) {
          break;
        }
        const outcome = await dispatchPushSafely(
          store,
          currentUser,
          {
            subscription: currentUser.subscription,
            payload: {
              kind: "due_reminder",
              title: reminder.title,
              body: reminder.body,
              tag: `reminder-${reminder.reminderKey}`,
              url: "/calendar",
              data: {
                eventUid: reminder.eventUid,
                courseId: reminder.courseId,
                windowHours: reminder.windowHours,
              },
            },
          },
          sendWebPush,
          nowIso,
        );
        if (outcome.subscriptionExpired) {
          currentUser = { ...currentUser, subscription: null, updatedAt: nowIso };
          break;
        }
        if (outcome.delivered) {
          sentReminderKeys.push(reminder.reminderKey);
        }
      }

      if (sentReminderKeys.length > 0) {
        await store.markRemindersSent(currentUser.userId, sentReminderKeys);
      }
    }

    const wantsGrades = preferences.gradeNotificationsEnabled;
    const wantsAssignments = Boolean(preferences.assignmentNotificationsEnabled);
    const wantsFiles = Boolean(preferences.fileNotificationsEnabled);
    if (
      (!wantsGrades && !wantsAssignments && !wantsFiles) ||
      !currentUser.subscription ||
      !currentUser.encryptedCanvasToken ||
      !env.TOKEN_ENCRYPTION_KEY
    ) {
      continue;
    }

    const pat = await decryptCanvasToken(
      currentUser.encryptedCanvasToken,
      env.TOKEN_ENCRYPTION_KEY,
      currentUser.userId,
    );
    if (!pat) {
      continue;
    }

    const coursesResult = await fetchCanvasJsonResult<CanvasCourse[]>(
      canvasOrigin,
      "/api/v1/users/self/favorites/courses?per_page=100",
      pat,
      fetchImpl,
    );
    if (!coursesResult.ok) {
      if (coursesResult.kind === "unauthorized") {
        await store.upsertUser({
          ...currentUser,
          encryptedCanvasToken: null,
          updatedAt: nowIso,
        });
      }
      continue;
    }

    const favoriteCourses = coursesResult.data.filter(
      (course) => course.workflow_state !== "completed" && course.workflow_state !== "deleted",
    );
    const courseNameById: Record<number, string> = {};
    for (const course of favoriteCourses) {
      courseNameById[course.id] = course.name || course.course_code || `Curso ${course.id}`;
    }

    if ((wantsGrades || wantsAssignments) && currentUser.subscription) {
      const allAssignments: CanvasAssignment[] = [];
      let authFailed = false;
      for (const course of favoriteCourses) {
        const assignmentsResult = await fetchCanvasJsonResult<CanvasAssignment[]>(
          canvasOrigin,
          `/api/v1/courses/${course.id}/assignments?per_page=100&include[]=submission&include[]=score_statistics`,
          pat,
          fetchImpl,
        );
        if (!assignmentsResult.ok) {
          if (assignmentsResult.kind === "unauthorized") {
            authFailed = true;
            break;
          }
          continue;
        }
        allAssignments.push(...assignmentsResult.data);
      }

      if (authFailed) {
        await store.upsertUser({
          ...currentUser,
          encryptedCanvasToken: null,
          updatedAt: nowIso,
        });
        continue;
      }

      if (wantsGrades && currentUser.subscription) {
        const previousGradeStates = await store.getGradeStates(currentUser.userId);
        const gradeResult = detectGradeUpdates(
          currentUser.userId,
          allAssignments,
          previousGradeStates,
          courseNameById,
          nowIso,
        );

        if (!currentUser.gradesSeededAt) {
          await store.upsertGradeStates(currentUser.userId, gradeResult.nextStates);
          currentUser = { ...currentUser, gradesSeededAt: nowIso, updatedAt: nowIso };
          await store.upsertUser(currentUser);
        } else {
          for (const update of gradeResult.updates) {
            if (!currentUser.subscription) {
              break;
            }
            const outcome = await dispatchPushSafely(
              store,
              currentUser,
              {
                subscription: currentUser.subscription,
                payload: {
                  kind: "grade_update",
                  title: update.title,
                  body: update.body,
                  tag: `grade-${update.assignmentId}`,
                  url: `/courses/${update.courseId}`,
                  data: {
                    courseId: update.courseId,
                    assignmentId: update.assignmentId,
                    scoreBase20: update.scoreBase20,
                  },
                },
              },
              sendWebPush,
              nowIso,
            );
            if (outcome.subscriptionExpired) {
              currentUser = { ...currentUser, subscription: null, updatedAt: nowIso };
              break;
            }
          }
          await store.upsertGradeStates(currentUser.userId, gradeResult.nextStates);
        }
      }

      if (wantsAssignments && currentUser.subscription) {
        const previousAssignmentStates = await store.getAssignmentStates(currentUser.userId);
        const assignmentResult = detectAssignmentUpdates(
          currentUser.userId,
          allAssignments,
          previousAssignmentStates,
          courseNameById,
          nowIso,
        );

        if (!currentUser.assignmentsSeededAt) {
          await store.upsertAssignmentStates(currentUser.userId, assignmentResult.nextStates);
          currentUser = { ...currentUser, assignmentsSeededAt: nowIso, updatedAt: nowIso };
          await store.upsertUser(currentUser);
        } else {
          const pushPayloads = buildAssignmentPushMessages(assignmentResult.updates);
          for (const payload of pushPayloads) {
            if (!currentUser.subscription) {
              break;
            }
            const outcome = await dispatchPushSafely(
              store,
              currentUser,
              {
                subscription: currentUser.subscription,
                payload,
              },
              sendWebPush,
              nowIso,
            );
            if (outcome.subscriptionExpired) {
              currentUser = { ...currentUser, subscription: null, updatedAt: nowIso };
              break;
            }
          }
          await store.upsertAssignmentStates(currentUser.userId, assignmentResult.nextStates);
        }
      }
    }

    if (wantsFiles && currentUser.subscription) {
      const allCourseFiles: CourseCanvasFile[] = [];
      let authFailed = false;
      for (const course of favoriteCourses) {
        const filesResult = await fetchCanvasJsonResult<CanvasFile[]>(
          canvasOrigin,
          `/api/v1/courses/${course.id}/files?per_page=100&sort=updated_at&order=desc`,
          pat,
          fetchImpl,
        );
        if (!filesResult.ok) {
          if (filesResult.kind === "unauthorized") {
            authFailed = true;
            break;
          }
          // Canvas returns 403 when the instructor hides the Files tab for students.
          continue;
        }
        for (const file of filesResult.data) {
          allCourseFiles.push({ courseId: course.id, file });
        }
      }

      if (authFailed) {
        await store.upsertUser({
          ...currentUser,
          encryptedCanvasToken: null,
          updatedAt: nowIso,
        });
        continue;
      }

      const previousFileStates = await store.getFileStates(currentUser.userId);
      const fileResult = detectFileUpdates(
        currentUser.userId,
        allCourseFiles,
        previousFileStates,
        courseNameById,
        nowIso,
      );

      if (!currentUser.filesSeededAt) {
        await store.upsertFileStates(currentUser.userId, fileResult.nextStates);
        currentUser = { ...currentUser, filesSeededAt: nowIso, updatedAt: nowIso };
        await store.upsertUser(currentUser);
      } else {
        const pushPayloads = buildFilePushMessages(fileResult.updates);
        for (const payload of pushPayloads) {
          if (!currentUser.subscription) {
            break;
          }
          const outcome = await dispatchPushSafely(
            store,
            currentUser,
            {
              subscription: currentUser.subscription,
              payload,
            },
            sendWebPush,
            nowIso,
          );
          if (outcome.subscriptionExpired) {
            currentUser = { ...currentUser, subscription: null, updatedAt: nowIso };
            break;
          }
        }
        await store.upsertFileStates(currentUser.userId, fileResult.nextStates);
      }
    }
  }
}
