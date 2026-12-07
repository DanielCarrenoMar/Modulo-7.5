import {
  customEventsToCalendarEvents,
  generateIcsCalendar,
  parseCustomEventIdFromUid,
  type CustomCalendarEvent,
  type PushPreferences,
  type WebPushSubscriptionPayload,
} from "@modulo7/shared";
import { Hono, type Context } from "hono";
import type { WorkerHonoEnv } from "../appEnv.ts";
import type { WorkerStore, StoredUserRecord } from "../db/repositories.ts";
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
  reminderWindowsHours: [24, 6, 2],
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

function mergeUniqueCustomEvents(
  existing: readonly CustomCalendarEvent[],
  incoming?: readonly CustomCalendarEvent[],
): CustomCalendarEvent[] {
  const merged = new Map<string, CustomCalendarEvent>();
  for (const event of existing) {
    if (event && typeof event.id === "string" && event.id.trim().length > 0) {
      merged.set(event.id, event);
    }
  }
  if (Array.isArray(incoming)) {
    for (const event of incoming) {
      if (event && typeof event.id === "string" && event.id.trim().length > 0) {
        merged.set(event.id, event);
      }
    }
  }
  return Array.from(merged.values());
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
  };
  try {
    body = await c.req.json<typeof body>();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  const existing = await store.getUserById(auth.userId);
  const preferences = normalizePreferences(body.preferences, existing?.preferences);

  const feedToken = preferences.calendarFeedEnabled
    ? (existing?.feedToken ?? generateOpaqueFeedToken())
    : null;
  const deletedEventUids = mergeUniqueEventUids(
    existing?.deletedEventUids ?? [],
    body.deletedEventUids,
  );
  const customEvents = mergeUniqueCustomEvents(existing?.customEvents ?? [], body.customEvents);
  const nowIso = Reflect.construct(Date, [nowMs]).toISOString();

  const record: StoredUserRecord = {
    userId: auth.userId,
    subscription:
      body.subscription !== undefined ? body.subscription : (existing?.subscription ?? null),
    preferences,
    feedToken,
    courseColors: body.courseColors ?? existing?.courseColors ?? {},
    customEvents,
    deletedEventUids,
    lastSeenAt: resolveNextLastSeenAt(existing?.lastSeenAt ?? null, nowMs),
    lastSeenActivityAt: existing?.lastSeenActivityAt ?? null,
    updatedAt: nowIso,
  };

  await store.upsertUser(record);
  return c.json({
    ok: true,
    enabled: true,
    feedToken,
    preferences,
    deletedEventUids,
    customEvents,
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

  const [gradeStates, sentReminderKeys] = await Promise.all([
    store.getGradeStates(auth.userId),
    store.getSentReminderKeys(auth.userId),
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
      deletedEventUidsCount: mergeUniqueEventUids(existing.deletedEventUids).length,
      customEventsCount: existing.customEvents.length,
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

  return c.json({
    ok: true,
    synced: true,
    deletedEventUids: mergeUniqueEventUids(existing.deletedEventUids),
    customEvents: existing.customEvents,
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

  const deletedEventUids = mergeUniqueEventUids(existing.deletedEventUids, body.deletedEventUids);
  const customEvents = mergeUniqueCustomEvents(existing.customEvents, body.customEvents);
  await store.upsertUser({
    ...existing,
    customEvents,
    courseColors: body.courseColors ?? existing.courseColors,
    deletedEventUids,
    lastSeenAt: resolveNextLastSeenAt(existing.lastSeenAt, nowMs),
    updatedAt: Reflect.construct(Date, [nowMs]).toISOString(),
  });

  return c.json({ ok: true, deletedEventUids, customEvents });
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

    const customEventId = parseCustomEventIdFromUid(uid);
    const canvasDeletedEventUids = mergeUniqueEventUids(existing.deletedEventUids);

    if (customEventId !== null) {
      const nextCustomEvents = existing.customEvents.filter((event) => event.id !== customEventId);
      await store.upsertUser({
        ...existing,
        customEvents: nextCustomEvents,
        deletedEventUids: canvasDeletedEventUids,
        lastSeenAt: resolveNextLastSeenAt(existing.lastSeenAt, nowMs),
        updatedAt: Reflect.construct(Date, [nowMs]).toISOString(),
      });

      return c.json({ ok: true, uid });
    }

    const deletedSet = new Set(canvasDeletedEventUids);
    deletedSet.add(uid);

    await store.upsertUser({
      ...existing,
      deletedEventUids: Array.from(deletedSet),
      lastSeenAt: resolveNextLastSeenAt(existing.lastSeenAt, nowMs),
      updatedAt: Reflect.construct(Date, [nowMs]).toISOString(),
    });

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

    const deletedUids = new Set(user.deletedEventUids);
    const customEvents = customEventsToCalendarEvents(user.customEvents, {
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

    const customEvents = customEventsToCalendarEvents(user.customEvents, {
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
