import {
  customEventsToCalendarEvents,
  generateIcsCalendar,
  isActiveCustomEvent,
  mergeCustomCalendarEvents,
  parseCustomEventIdFromUid,
  type CustomCalendarEvent,
  type PushPreferences,
  type WebPushSubscriptionPayload,
} from "@modulo7/shared";
import { Hono, type Context } from "hono";
import type { WorkerHonoEnv } from "../appEnv.ts";
import type { StoredGlobalState, StoredUserRecord, WorkerStore } from "../db/repositories.ts";
import type { WebPushDispatchMessage, WorkerEnv } from "../env.ts";
import { requireCanvasAuth, requireStore } from "../middleware.ts";
import { detectDueReminders } from "../services/gradeMonitor.ts";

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
    remindersEnabled: input?.remindersEnabled ?? fallback.remindersEnabled,
    reminderWindowsHours: Array.isArray(windows)
      ? windows.filter((value) => typeof value === "number" && Number.isFinite(value) && value > 0)
      : [],
    calendarFeedEnabled: input?.calendarFeedEnabled ?? fallback.calendarFeedEnabled,
    messageNotificationsEnabled:
      input?.messageNotificationsEnabled ?? fallback.messageNotificationsEnabled ?? false,
  };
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
        moduleIds.filter(
          (id): id is number => typeof id === "number" && Number.isFinite(id),
        ),
      ),
    );
    if (uniqueIds.length > 0) {
      normalized[String(courseId)] = uniqueIds;
    }
  }
  return normalized;
}

function normalizeGlobalState(input: unknown): StoredGlobalState {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { expandedModules: {} };
  }
  const raw = input as { expandedModules?: unknown };
  return {
    expandedModules: normalizeExpandedModules(raw.expandedModules),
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
        : (existing?.globalState ?? { expandedModules: {} }),
    updatedAt: nowIso,
  };

  await store.upsertUser(record);
  await Promise.all([
    store.upsertCalendarEvents(auth.userId, customEvents, nowIso),
    store.addDeletedCanvasEventUids(auth.userId, deletedEventUids, nowIso),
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
    globalState: existing.globalState ?? { expandedModules: {} },
    updatedAt: Reflect.construct(Date, [nowMs]).toISOString(),
  };

  await store.upsertUser(record);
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

  const nextLastSeenAt = resolveNextLastSeenAt(existing.lastSeenAt, nowMs);
  let currentUpdatedAt = existing.updatedAt;
  if (nextLastSeenAt !== existing.lastSeenAt) {
    currentUpdatedAt = Reflect.construct(Date, [nowMs]).toISOString();
    await store.upsertUser({
      ...existing,
      lastSeenAt: nextLastSeenAt,
      updatedAt: currentUpdatedAt,
    });
  }

  const [gradeStates, sentReminderKeys, customEvents, deletedEventUids] = await Promise.all([
    store.getGradeStates(auth.userId),
    store.getSentReminderKeys(auth.userId),
    store.getCalendarEvents(auth.userId),
    store.getDeletedCanvasEventUids(auth.userId),
  ]);
  const preferences = normalizePreferences(existing.preferences);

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
      state: { expandedModules: {} },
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

  const stateObj = body.state as { expandedModules?: unknown };
  if (
    stateObj.expandedModules !== undefined &&
    (stateObj.expandedModules === null ||
      typeof stateObj.expandedModules !== "object" ||
      Array.isArray(stateObj.expandedModules))
  ) {
    return c.json({ error: "Invalid expandedModules map" }, 400);
  }

  const existing = await store.getUserById(auth.userId);
  if (!existing) {
    return c.json({ error: "Server sync is not enabled for this user" }, 404);
  }

  const state = normalizeGlobalState(body.state);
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

export async function runScheduledNotifications(
  _env: WorkerEnv,
  store: WorkerStore,
  _fetchImpl: typeof fetch,
  sendWebPush: (message: WebPushDispatchMessage) => Promise<void>,
  nowMs: number,
): Promise<void> {
  const users = await store.listActiveUsers();

  for (const user of users) {
    const wantsReminders = user.preferences.remindersEnabled;
    if (!wantsReminders || !user.subscription) {
      continue;
    }

    const storedCustomEvents = await store.getCalendarEvents(user.userId);
    const customEvents = customEventsToCalendarEvents(storedCustomEvents, {
      now: nowMs,
      courseColorById: user.courseColors,
    });

    const sentKeys = await store.getSentReminderKeys(user.userId);
    const reminders = detectDueReminders(customEvents, sentKeys, {
      now: nowMs,
      remindersEnabled: true,
      reminderWindowsHours: user.preferences.reminderWindowsHours,
    });

    for (const reminder of reminders) {
      await sendWebPush({
        subscription: user.subscription,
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
      });
    }

    if (reminders.length > 0) {
      await store.markRemindersSent(
        user.userId,
        reminders.map((reminder) => reminder.reminderKey),
      );
    }
  }
}
