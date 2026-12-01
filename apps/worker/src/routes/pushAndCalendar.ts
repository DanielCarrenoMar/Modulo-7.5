import {
  aiEvaluationsToCalendarEvents,
  assignmentsToCalendarEvents,
  generateIcsCalendar,
  isAiEvaluationEventUid,
  parseAiEvaluationIdFromUid,
  type CanvasAssignment,
  type CanvasCourse,
  type LocalAiEvaluation,
  type PushPreferences,
  type WebPushSubscriptionPayload,
} from "@modulo7/shared";

interface CanvasSelfProfile {
  id: number;
}

interface CanvasSelfColors {
  custom_colors?: Record<string, string>;
}
import type { WorkerStore, StoredUserRecord } from "../db/repositories.ts";
import { resolveCanvasOrigin, type WebPushDispatchMessage, type WorkerEnv } from "../env.ts";
import { createResponse } from "../httpUtils.ts";
import { fetchCanvasJson, fetchCanvasJsonResult } from "../services/canvasUpstream.ts";
import { decryptPat, encryptPat } from "../services/crypto.ts";
import { detectDueReminders, detectGradeUpdates } from "../services/gradeMonitor.ts";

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
    if (typeof uid === "string" && uid.trim().length > 0 && !isAiEvaluationEventUid(uid)) {
      merged.add(uid);
    }
  }
  if (Array.isArray(incoming)) {
    for (const uid of incoming) {
      if (typeof uid === "string" && uid.trim().length > 0 && !isAiEvaluationEventUid(uid)) {
        merged.add(uid);
      }
    }
  }
  return Array.from(merged);
}

function mergeUniqueAiEvaluations(
  existing: readonly LocalAiEvaluation[],
  incoming?: readonly LocalAiEvaluation[],
): LocalAiEvaluation[] {
  const merged = new Map<string, LocalAiEvaluation>();
  for (const evaluation of existing) {
    if (evaluation && typeof evaluation.id === "string" && evaluation.id.trim().length > 0) {
      merged.set(evaluation.id, evaluation);
    }
  }
  if (Array.isArray(incoming)) {
    for (const evaluation of incoming) {
      if (evaluation && typeof evaluation.id === "string" && evaluation.id.trim().length > 0) {
        merged.set(evaluation.id, evaluation);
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
  if (!env.ENCRYPTION_KEY) {
    return Response.json({ error: "Server encryption key is not configured" }, { status: 500 });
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

function parseCanvasCourseColors(
  userColors: CanvasSelfColors | null,
  overrides: Readonly<Record<number, string>>,
): Record<number, string> {
  const merged: Record<number, string> = {};
  if (userColors?.custom_colors) {
    for (const [key, value] of Object.entries(userColors.custom_colors)) {
      const match = key.match(/^course_(\d+)$/);
      if (match && typeof value === "string" && value.trim()) {
        merged[Number(match[1])] = value.trim();
      }
    }
  }
  for (const [courseId, color] of Object.entries(overrides)) {
    if (typeof color === "string" && color.trim()) {
      merged[Number(courseId)] = color.trim();
    }
  }
  return merged;
}

async function fetchUserCoursesAndAssignments(
  canvasOrigin: string,
  pat: string,
  fetchImpl: typeof fetch,
  includeScoreStatistics: boolean,
): Promise<{
  ok: boolean;
  courses: CanvasCourse[];
  courseNameById: Record<number, string>;
  assignments: CanvasAssignment[];
}> {
  const coursesResult = await fetchCanvasJsonResult<CanvasCourse[]>(
    canvasOrigin,
    "/api/v1/users/self/favorites/courses?per_page=100",
    pat,
    fetchImpl,
  );
  if (!coursesResult.ok) {
    return { ok: false, courses: [], courseNameById: {}, assignments: [] };
  }
  const courses = coursesResult.data ?? [];

  const courseNameById: Record<number, string> = {};
  for (const course of courses) {
    courseNameById[course.id] = course.name;
  }

  const query = includeScoreStatistics
    ? "?include[]=score_statistics&per_page=100"
    : "?per_page=100";

  const assignmentLists = await Promise.all(
    courses.map((course) =>
      fetchCanvasJson<CanvasAssignment[]>(
        canvasOrigin,
        `/api/v1/courses/${course.id}/assignments${query}`,
        pat,
        fetchImpl,
      ),
    ),
  );

  const assignments: CanvasAssignment[] = [];
  for (const list of assignmentLists) {
    if (Array.isArray(list)) {
      assignments.push(...list);
    }
  }

  return { ok: true, courses, courseNameById, assignments };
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
    aiEvaluations?: LocalAiEvaluation[];
    deletedEventUids?: string[];
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const existing = await store.getUserById(auth.userId);
  const preferences = normalizePreferences(body.preferences, existing?.preferences);

  const encryptedPat = await encryptPat(auth.pat, env.ENCRYPTION_KEY as string);
  const feedToken = preferences.calendarFeedEnabled
    ? (existing?.feedToken ?? generateOpaqueFeedToken())
    : null;
  const deletedEventUids = mergeUniqueEventUids(
    existing?.deletedEventUids ?? [],
    body.deletedEventUids,
  );
  const aiEvaluations = mergeUniqueAiEvaluations(existing?.aiEvaluations ?? [], body.aiEvaluations);

  const record: StoredUserRecord = {
    userId: auth.userId,
    encryptedPat,
    subscription:
      body.subscription !== undefined ? body.subscription : (existing?.subscription ?? null),
    preferences,
    feedToken,
    courseColors: body.courseColors ?? existing?.courseColors ?? {},
    aiEvaluations,
    deletedEventUids,
    updatedAt: Reflect.construct(Date, [nowMs]).toISOString(),
  };

  await store.upsertUser(record);
  return Response.json({
    ok: true,
    enabled: true,
    feedToken,
    preferences,
    deletedEventUids,
    aiEvaluations,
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
  const encryptedPat = await encryptPat(auth.pat, env.ENCRYPTION_KEY as string);
  const feedToken = preferences.calendarFeedEnabled
    ? (existing.feedToken ?? generateOpaqueFeedToken())
    : null;

  const record: StoredUserRecord = {
    userId: auth.userId,
    encryptedPat,
    subscription: existing.subscription,
    preferences,
    feedToken,
    courseColors: existing.courseColors,
    aiEvaluations: existing.aiEvaluations,
    deletedEventUids: mergeUniqueEventUids(existing.deletedEventUids),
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
      subscribed: false,
      feedToken: null,
      preferences: DEFAULT_PREFERENCES,
      stats: {
        deletedEventUidsCount: 0,
        aiEvaluationsCount: 0,
        gradeStatesCount: 0,
        sentRemindersCount: 0,
      },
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
    updatedAt: existing.updatedAt,
    subscribed: Boolean(existing.subscription),
    feedToken: preferences.calendarFeedEnabled ? existing.feedToken : null,
    preferences,
    stats: {
      deletedEventUidsCount: mergeUniqueEventUids(existing.deletedEventUids).length,
      aiEvaluationsCount: existing.aiEvaluations.length,
      gradeStatesCount: gradeStates.length,
      sentRemindersCount: sentReminderKeys.length,
    },
  });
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
      aiEvaluations: [],
    });
  }

  return Response.json({
    ok: true,
    synced: true,
    deletedEventUids: mergeUniqueEventUids(existing.deletedEventUids),
    aiEvaluations: existing.aiEvaluations,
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
    aiEvaluations?: LocalAiEvaluation[];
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

  const encryptedPat = await encryptPat(auth.pat, env.ENCRYPTION_KEY as string);
  const deletedEventUids = mergeUniqueEventUids(existing.deletedEventUids, body.deletedEventUids);
  const aiEvaluations = mergeUniqueAiEvaluations(existing.aiEvaluations, body.aiEvaluations);
  await store.upsertUser({
    ...existing,
    encryptedPat,
    aiEvaluations,
    courseColors: body.courseColors ?? existing.courseColors,
    deletedEventUids,
    updatedAt: Reflect.construct(Date, [nowMs]).toISOString(),
  });

  return Response.json({ ok: true, deletedEventUids, aiEvaluations });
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

  const aiEvaluationId = parseAiEvaluationIdFromUid(uid);
  const canvasDeletedEventUids = mergeUniqueEventUids(existing.deletedEventUids);

  if (aiEvaluationId !== null) {
    const nextAiEvaluations = existing.aiEvaluations.filter(
      (evaluation) => evaluation.id !== aiEvaluationId,
    );
    await store.upsertUser({
      ...existing,
      aiEvaluations: nextAiEvaluations,
      deletedEventUids: canvasDeletedEventUids,
      updatedAt: Reflect.construct(Date, [nowMs]).toISOString(),
    });

    return Response.json({ ok: true, uid });
  }

  const deletedSet = new Set(canvasDeletedEventUids);
  deletedSet.add(uid);

  await store.upsertUser({
    ...existing,
    deletedEventUids: Array.from(deletedSet),
    updatedAt: Reflect.construct(Date, [nowMs]).toISOString(),
  });

  return Response.json({ ok: true, uid });
}

export async function handleCalendarFeedIcs(
  feedToken: string,
  env: WorkerEnv,
  store: WorkerStore,
  fetchImpl: typeof fetch,
  nowMs: number,
  method = "GET",
): Promise<Response> {
  if (!env.ENCRYPTION_KEY) {
    return Response.json({ error: "Server encryption key is not configured" }, { status: 500 });
  }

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

  let pat: string;
  try {
    pat = await decryptPat(user.encryptedPat, env.ENCRYPTION_KEY);
  } catch {
    return Response.json({ error: "Unable to decrypt stored credentials" }, { status: 500 });
  }

  const canvasOrigin = resolveCanvasOrigin(env);

  const [coursesData, userColors] = await Promise.all([
    fetchUserCoursesAndAssignments(canvasOrigin, pat, fetchImpl, false),
    fetchCanvasJson<CanvasSelfColors>(canvasOrigin, "/api/v1/users/self/colors", pat, fetchImpl),
  ]);

  if (!coursesData.ok) {
    return Response.json({ error: "Upstream Canvas request failed" }, { status: 502 });
  }

  const { courseNameById, assignments } = coursesData;
  const courseColorById = parseCanvasCourseColors(userColors, user.courseColors);
  const deletedUids = new Set(user.deletedEventUids);

  const canvasEvents = assignmentsToCalendarEvents(assignments, courseNameById, {
    now: nowMs,
    courseColorById,
  }).filter((event) => !deletedUids.has(event.uid));
  const aiEvents = aiEvaluationsToCalendarEvents(user.aiEvaluations, {
    now: nowMs,
    courseColorById,
  });

  const combinedEvents = [...canvasEvents, ...aiEvents];

  const icsContent = generateIcsCalendar(combinedEvents, {
    calendarName: "Modulo 7.5",
    now: nowMs,
  });

  return createResponse(icsContent, {
    status: 200,
    headers,
  });
}

export async function runScheduledNotifications(
  env: WorkerEnv,
  store: WorkerStore,
  fetchImpl: typeof fetch,
  sendWebPush: (message: WebPushDispatchMessage) => Promise<void>,
  nowMs: number,
): Promise<void> {
  if (!env.ENCRYPTION_KEY) {
    return;
  }

  const nowIso = Reflect.construct(Date, [nowMs]).toISOString();
  const canvasOrigin = resolveCanvasOrigin(env);
  const users = await store.listActiveUsers();

  for (const user of users) {
    const wantsGrades = user.preferences.gradeNotificationsEnabled;
    const wantsReminders = user.preferences.remindersEnabled;
    if ((!wantsGrades && !wantsReminders) || !user.subscription) {
      continue;
    }

    let pat: string;
    try {
      pat = await decryptPat(user.encryptedPat, env.ENCRYPTION_KEY);
    } catch {
      continue;
    }

    const { courseNameById, assignments } = await fetchUserCoursesAndAssignments(
      canvasOrigin,
      pat,
      fetchImpl,
      wantsGrades,
    );

    if (wantsGrades) {
      const previousStates = await store.getGradeStates(user.userId);
      const { updates, nextStates } = detectGradeUpdates(
        user.userId,
        assignments,
        previousStates,
        courseNameById,
        nowIso,
      );

      for (const update of updates) {
        await sendWebPush({
          subscription: user.subscription,
          payload: {
            kind: "grade_update",
            title: update.title,
            body: update.body,
            tag: `grade-${update.assignmentId}-${update.stateHash}`,
            url: `/courses/${update.courseId}`,
            data: {
              assignmentId: update.assignmentId,
              courseId: update.courseId,
              scoreBase20: update.scoreBase20,
              scoreStatisticsBase20: update.scoreStatisticsBase20,
            },
          },
        });
      }

      await store.upsertGradeStates(user.userId, nextStates);
    }

    if (wantsReminders) {
      const deletedUids = new Set(user.deletedEventUids);
      const canvasEvents = assignmentsToCalendarEvents(assignments, courseNameById, {
        now: nowMs,
      }).filter((event) => !deletedUids.has(event.uid));
      const aiEvents = aiEvaluationsToCalendarEvents(user.aiEvaluations, {
        now: nowMs,
      });
      const events = [...canvasEvents, ...aiEvents];

      const sentKeys = await store.getSentReminderKeys(user.userId);
      const reminders = detectDueReminders(events, sentKeys, {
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
}
