import {
  customEventsToCalendarEvents,
  generateIcsCalendar,
  parseCustomEventIdFromUid,
  type CustomCalendarEvent,
  type PushPreferences,
  type WebPushSubscriptionPayload,
} from "@modulo7/shared";

interface CanvasSelfProfile {
  id: number;
}

import type { WorkerStore, StoredUserRecord } from "../db/repositories.ts";
import { resolveCanvasOrigin, type WebPushDispatchMessage, type WorkerEnv } from "../env.ts";
import { createResponse } from "../httpUtils.ts";
import { fetchCanvasJsonResult } from "../services/canvasUpstream.ts";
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
  };
}

function extractBearerPat(request: Request): string | null {
  const auth = request.headers.get("Authorization")?.trim();
  if (!auth) {
    return null;
  }
  const match = auth.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  return token && token.length > 0 ? token : null;
}

async function authenticateCanvasUser(
  request: Request,
  env: WorkerEnv,
  fetchImpl: typeof fetch,
): Promise<{ pat: string; userId: string } | Response> {
  const pat = extractBearerPat(request);
  if (!pat) {
    return Response.json({ error: "Missing Authorization Bearer token" }, { status: 401 });
  }

  const canvasOrigin = resolveCanvasOrigin(env);
  const profileResult = await fetchCanvasJsonResult<CanvasSelfProfile>(
    canvasOrigin,
    "/api/v1/users/self/profile",
    pat,
    fetchImpl,
  );
  if (!profileResult.ok) {
    if (profileResult.kind === "unauthorized") {
      return Response.json({ error: "Invalid Canvas token" }, { status: 401 });
    }
    return Response.json(
      {
        error: "Upstream Canvas request failed",
        ...(profileResult.status !== undefined ? { upstreamStatus: profileResult.status } : {}),
      },
      { status: 502 },
    );
  }
  if (!profileResult.data?.id) {
    return Response.json({ error: "Invalid Canvas token" }, { status: 401 });
  }

  return { pat, userId: String(profileResult.data.id) };
}

export async function handlePushSubscribe(
  request: Request,
  env: WorkerEnv,
  store: WorkerStore,
  fetchImpl: typeof fetch,
  nowMs: number,
): Promise<Response> {
  const auth = await authenticateCanvasUser(request, env, fetchImpl);
  if (auth instanceof Response) {
    return auth;
  }

  let body: {
    subscription?: WebPushSubscriptionPayload | null;
    preferences?: Partial<PushPreferences>;
    courseColors?: Record<number, string>;
    customEvents?: CustomCalendarEvent[];
    deletedEventUids?: string[];
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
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
  return Response.json({
    ok: true,
    enabled: true,
    feedToken,
    preferences,
    deletedEventUids,
    customEvents,
  });
}

export async function handleGetPushPreferences(
  request: Request,
  env: WorkerEnv,
  store: WorkerStore,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const auth = await authenticateCanvasUser(request, env, fetchImpl);
  if (auth instanceof Response) {
    return auth;
  }

  const existing = await store.getUserById(auth.userId);
  if (!existing) {
    return Response.json({
      ok: true,
      enabled: false,
      subscribed: false,
      feedToken: null,
      preferences: DEFAULT_PREFERENCES,
    });
  }

  const preferences = normalizePreferences(existing.preferences);
  return Response.json({
    ok: true,
    enabled: true,
    subscribed: Boolean(existing.subscription),
    feedToken: preferences.calendarFeedEnabled ? existing.feedToken : null,
    preferences,
  });
}

export async function handlePushPreferences(
  request: Request,
  env: WorkerEnv,
  store: WorkerStore,
  fetchImpl: typeof fetch,
  nowMs: number,
): Promise<Response> {
  const auth = await authenticateCanvasUser(request, env, fetchImpl);
  if (auth instanceof Response) {
    return auth;
  }

  let body: Partial<PushPreferences>;
  try {
    body = (await request.json()) as Partial<PushPreferences>;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const existing = await store.getUserById(auth.userId);
  if (!existing) {
    return Response.json({ error: "Server sync is not enabled for this user" }, { status: 404 });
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
  return Response.json({ ok: true, enabled: true, feedToken, preferences });
}

export async function handleGetServerSyncStatus(
  request: Request,
  env: WorkerEnv,
  store: WorkerStore,
  fetchImpl: typeof fetch,
  nowMs = Date.now(),
): Promise<Response> {
  const auth = await authenticateCanvasUser(request, env, fetchImpl);
  if (auth instanceof Response) {
    return auth;
  }

  const existing = await store.getUserById(auth.userId);
  if (!existing) {
    return Response.json({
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

  return Response.json({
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
}

export async function handleUpdateActivityLastSeen(
  request: Request,
  env: WorkerEnv,
  store: WorkerStore,
  fetchImpl: typeof fetch,
  nowMs: number,
): Promise<Response> {
  const auth = await authenticateCanvasUser(request, env, fetchImpl);
  if (auth instanceof Response) {
    return auth;
  }

  let body: { lastSeenActivityAt?: unknown };
  try {
    body = (await request.json()) as { lastSeenActivityAt?: unknown };
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (
    typeof body.lastSeenActivityAt !== "string" ||
    body.lastSeenActivityAt.trim().length === 0 ||
    Number.isNaN(Date.parse(body.lastSeenActivityAt))
  ) {
    return Response.json({ error: "Invalid lastSeenActivityAt timestamp" }, { status: 400 });
  }

  const existing = await store.getUserById(auth.userId);
  if (!existing) {
    return Response.json({ error: "Server sync is not enabled for this user" }, { status: 404 });
  }

  const nextLastSeenActivityAt = body.lastSeenActivityAt.trim();
  await store.upsertUser({
    ...existing,
    lastSeenAt: resolveNextLastSeenAt(existing.lastSeenAt, nowMs),
    lastSeenActivityAt: nextLastSeenActivityAt,
    updatedAt: Reflect.construct(Date, [nowMs]).toISOString(),
  });

  return Response.json({ ok: true, lastSeenActivityAt: nextLastSeenActivityAt });
}

export async function handleDeleteServerSync(
  request: Request,
  env: WorkerEnv,
  store: WorkerStore,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const auth = await authenticateCanvasUser(request, env, fetchImpl);
  if (auth instanceof Response) {
    return auth;
  }

  await store.deleteUser(auth.userId);
  return Response.json({ ok: true, deleted: true });
}

export async function handleGetCalendarEvents(
  request: Request,
  env: WorkerEnv,
  store: WorkerStore,
  fetchImpl: typeof fetch,
  nowMs = Date.now(),
): Promise<Response> {
  const auth = await authenticateCanvasUser(request, env, fetchImpl);
  if (auth instanceof Response) {
    return auth;
  }

  const existing = await store.getUserById(auth.userId);
  if (!existing) {
    return Response.json({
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

  return Response.json({
    ok: true,
    synced: true,
    deletedEventUids: mergeUniqueEventUids(existing.deletedEventUids),
    customEvents: existing.customEvents,
    lastSeenActivityAt: existing.lastSeenActivityAt,
  });
}

export async function handleCalendarEventsSync(
  request: Request,
  env: WorkerEnv,
  store: WorkerStore,
  fetchImpl: typeof fetch,
  nowMs: number,
): Promise<Response> {
  const auth = await authenticateCanvasUser(request, env, fetchImpl);
  if (auth instanceof Response) {
    return auth;
  }

  let body: {
    customEvents?: CustomCalendarEvent[];
    courseColors?: Record<number, string>;
    deletedEventUids?: string[];
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const existing = await store.getUserById(auth.userId);
  if (!existing) {
    return Response.json({ error: "Sync is not enabled for this user" }, { status: 404 });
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

  return Response.json({ ok: true, deletedEventUids, customEvents });
}

export async function handleCalendarEventDelete(
  request: Request,
  uid: string,
  env: WorkerEnv,
  store: WorkerStore,
  fetchImpl: typeof fetch,
  nowMs: number,
): Promise<Response> {
  const auth = await authenticateCanvasUser(request, env, fetchImpl);
  if (auth instanceof Response) {
    return auth;
  }

  const existing = await store.getUserById(auth.userId);
  if (!existing) {
    return Response.json({ ok: true, uid });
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

    return Response.json({ ok: true, uid });
  }

  const deletedSet = new Set(canvasDeletedEventUids);
  deletedSet.add(uid);

  await store.upsertUser({
    ...existing,
    deletedEventUids: Array.from(deletedSet),
    lastSeenAt: resolveNextLastSeenAt(existing.lastSeenAt, nowMs),
    updatedAt: Reflect.construct(Date, [nowMs]).toISOString(),
  });

  return Response.json({ ok: true, uid });
}

export async function handleCalendarFeedIcs(
  feedToken: string,
  _env: WorkerEnv,
  store: WorkerStore,
  _fetchImpl: typeof fetch,
  nowMs: number,
  method = "GET",
): Promise<Response> {
  const user = await store.getUserByFeedToken(feedToken);
  if (!user || !user.preferences.calendarFeedEnabled) {
    return Response.json({ error: "Calendar feed not found" }, { status: 404 });
  }

  const headers = {
    "Content-Type": "text/calendar; charset=utf-8",
    "Content-Disposition": 'inline; filename="modulo7.ics"',
    "Cache-Control": "private, max-age=300",
  };

  if (method.toUpperCase() === "HEAD") {
    return createResponse(null, { status: 200, headers });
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

  return createResponse(icsContent, {
    status: 200,
    headers,
  });
}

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
