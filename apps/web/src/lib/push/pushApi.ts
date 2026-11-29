import type {
  LocalAiEvaluation,
  PushPreferences,
  WebPushSubscriptionPayload,
} from "@modulo7/shared";

function getWorkerBaseUrl(): string {
  const configured = import.meta.env.VITE_WORKER_BASE_URL;
  if (typeof configured === "string" && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, "");
  }
  return "";
}

export function buildWebcalFeedUrl(feedToken: string): string {
  const baseUrl = getWorkerBaseUrl();
  const origin =
    baseUrl.length > 0
      ? baseUrl
      : typeof window !== "undefined"
        ? window.location.origin
        : "https://modulo7.ucab.edu.ve";
  const webcalBase = origin.replace(/^https?:/i, "webcal:");
  return `${webcalBase}/calendar/${encodeURIComponent(feedToken)}.ics`;
}

export async function obtainWebPushSubscription(): Promise<WebPushSubscriptionPayload | null> {
  if (
    typeof window === "undefined" ||
    !("Notification" in window) ||
    !("serviceWorker" in navigator)
  ) {
    return null;
  }

  let permission = window.Notification.permission;
  if (permission === "default") {
    permission = await window.Notification.requestPermission();
  }
  if (permission !== "granted") {
    return null;
  }

  const registration = await navigator.serviceWorker.ready;
  if (!registration?.pushManager) {
    return null;
  }

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    const vapidKey = import.meta.env.VITE_VAPID_PUBLIC_KEY;
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      ...(typeof vapidKey === "string" && vapidKey.trim().length > 0
        ? { applicationServerKey: vapidKey.trim() }
        : {}),
    });
  }

  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    return null;
  }

  return {
    endpoint: json.endpoint,
    keys: {
      p256dh: json.keys.p256dh,
      auth: json.keys.auth,
    },
  };
}

export interface PushSyncResponse {
  ok: boolean;
  enabled?: boolean;
  subscribed?: boolean;
  feedToken?: string | null;
  preferences?: PushPreferences;
  deletedEventUids?: string[];
  aiEvaluations?: LocalAiEvaluation[];
}

export interface ServerSyncStatusResponse {
  ok: boolean;
  enabled: boolean;
  updatedAt: string | null;
  subscribed: boolean;
  feedToken: string | null;
  preferences: PushPreferences;
  stats: {
    deletedEventUidsCount: number;
    aiEvaluationsCount: number;
    gradeStatesCount: number;
    sentRemindersCount: number;
  };
}

export interface CalendarEventsSyncResponse {
  ok: boolean;
  synced?: boolean;
  deletedEventUids?: string[];
  aiEvaluations?: LocalAiEvaluation[];
}

async function workerJsonRequest<T>(
  path: string,
  token: string,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  body?: unknown,
): Promise<T> {
  const response = await fetch(`${getWorkerBaseUrl()}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  if (!response.ok) {
    throw Error(`Worker request ${method} ${path} failed with ${response.status}`);
  }

  return (await response.json()) as T;
}

export async function subscribePushOnWorker(
  token: string,
  payload: {
    subscription: WebPushSubscriptionPayload | null;
    preferences: PushPreferences;
    courseColors?: Record<number, string>;
    aiEvaluations?: LocalAiEvaluation[];
    deletedEventUids?: string[];
  },
): Promise<PushSyncResponse> {
  return workerJsonRequest<PushSyncResponse>("/push/subscribe", token, "POST", payload);
}

export async function getServerSyncStatusFromWorker(
  token: string,
): Promise<ServerSyncStatusResponse> {
  return workerJsonRequest<ServerSyncStatusResponse>("/server-sync", token, "GET");
}

export async function deleteServerSyncOnWorker(
  token: string,
): Promise<{ ok: boolean; deleted?: boolean }> {
  return workerJsonRequest<{ ok: boolean; deleted?: boolean }>("/server-sync", token, "DELETE");
}

export async function getPushPreferencesFromWorker(token: string): Promise<PushSyncResponse> {
  return workerJsonRequest<PushSyncResponse>("/push/preferences", token, "GET");
}

export async function updatePushPreferencesOnWorker(
  token: string,
  preferences: PushPreferences,
): Promise<PushSyncResponse> {
  return workerJsonRequest<PushSyncResponse>("/push/preferences", token, "PATCH", preferences);
}

export async function getCalendarEventsFromWorker(
  token: string,
): Promise<CalendarEventsSyncResponse> {
  return workerJsonRequest<CalendarEventsSyncResponse>("/calendar/events", token, "GET");
}

export async function syncCalendarEventsOnWorker(
  token: string,
  payload: {
    aiEvaluations?: LocalAiEvaluation[];
    courseColors?: Record<number, string>;
    deletedEventUids?: string[];
  },
): Promise<CalendarEventsSyncResponse> {
  return workerJsonRequest<CalendarEventsSyncResponse>("/calendar/events", token, "PUT", payload);
}

export async function deleteCalendarEventOnWorker(
  token: string,
  uid: string,
): Promise<{ ok: boolean }> {
  return workerJsonRequest<{ ok: boolean }>(
    `/calendar/events/${encodeURIComponent(uid)}`,
    token,
    "DELETE",
  );
}
