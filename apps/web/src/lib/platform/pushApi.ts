import type {
  CustomCalendarEvent,
  PushPreferences,
  ScheduleSyncPayload,
  WebPushSubscriptionPayload,
} from "@modulo7/shared";
import { isInstalledWebApp } from "./connectivity.ts";
import type { RecentFileEntry } from "../domain/recentFilesStore.ts";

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

export type NotificationPermissionState = NotificationPermission | "unsupported";

export function getNotificationPermissionState(): NotificationPermissionState {
  if (typeof window === "undefined" || !("Notification" in window) || !window.Notification) {
    return "unsupported";
  }
  return window.Notification.permission;
}

/** Returns true when the app is running as an installed standalone PWA. */
export function isStandalonePwa(): boolean {
  return isInstalledWebApp();
}

/** Checks whether the active service worker registration currently holds a push subscription. */
export async function hasActivePushSubscription(): Promise<boolean> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !navigator.serviceWorker
  ) {
    return false;
  }
  try {
    const registration = await navigator.serviceWorker.ready;
    if (!registration?.pushManager) {
      return false;
    }
    const subscription = await registration.pushManager.getSubscription();
    return subscription !== null;
  } catch {
    return false;
  }
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replaceAll("-", "+").replaceAll("_", "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function showLocalNotification(
  title: string,
  options?: NotificationOptions,
): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window) || !window.Notification) {
    return false;
  }

  let permission = window.Notification.permission;
  if (permission === "default") {
    permission = await window.Notification.requestPermission();
  }
  if (permission !== "granted") {
    return false;
  }

  const notificationOptions: NotificationOptions = {
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    ...options,
  };

  if ("serviceWorker" in navigator) {
    const registration = await navigator.serviceWorker.ready;
    if (typeof registration?.showNotification === "function") {
      await registration.showNotification(title, notificationOptions);
      return true;
    }
  }

  if (typeof window.Notification === "function") {
    Reflect.construct(window.Notification, [title, notificationOptions]);
    return true;
  }

  return false;
}

export async function obtainWebPushSubscription(): Promise<WebPushSubscriptionPayload | null> {
  if (
    typeof window === "undefined" ||
    !("Notification" in window) ||
    !window.Notification ||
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
        ? { applicationServerKey: urlBase64ToUint8Array(vapidKey.trim()) }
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
  customEvents?: CustomCalendarEvent[];
}

export interface ServerSyncStatusResponse {
  ok: boolean;
  enabled: boolean;
  updatedAt: string | null;
  lastSeenAt?: string | null;
  lastSeenActivityAt?: string | null;
  subscribed: boolean;
  feedToken: string | null;
  preferences: PushPreferences;
  stats: {
    deletedEventUidsCount: number;
    customEventsCount: number;
    gradeStatesCount: number;
    sentRemindersCount: number;
  };
}

export interface CalendarEventsSyncResponse {
  ok: boolean;
  synced?: boolean;
  deletedEventUids?: string[];
  customEvents?: CustomCalendarEvent[];
  lastSeenActivityAt?: string | null;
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
    customEvents?: CustomCalendarEvent[];
    deletedEventUids?: string[];
    globalState?: GlobalStatePayload;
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
    customEvents?: CustomCalendarEvent[];
    courseColors?: Record<number, string>;
    deletedEventUids?: string[];
  },
): Promise<CalendarEventsSyncResponse> {
  return workerJsonRequest<CalendarEventsSyncResponse>("/calendar/events", token, "PUT", payload);
}

export async function updateActivityLastSeenOnWorker(
  token: string,
  lastSeenActivityAt: string,
): Promise<{ ok: boolean; lastSeenActivityAt: string }> {
  return workerJsonRequest<{ ok: boolean; lastSeenActivityAt: string }>(
    "/activity/last-seen",
    token,
    "PUT",
    { lastSeenActivityAt },
  );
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

export async function clearCalendarEventsOnWorker(
  token: string,
): Promise<{ ok: boolean; deleted?: boolean }> {
  return workerJsonRequest<{ ok: boolean; deleted?: boolean }>(
    "/calendar/events",
    token,
    "DELETE",
  );
}

export interface RemoteCourseAbsenceEntry {
  count: number;
  updatedAt: string;
}

export interface GlobalStatePayload {
  expandedModules?: Record<string, number[]>;
  recentFiles?: RecentFileEntry[];
  courseAbsences?: Record<string, RemoteCourseAbsenceEntry>;
}

export interface GlobalStateSyncResponse {
  ok: boolean;
  synced?: boolean;
  state?: GlobalStatePayload;
}

export async function getGlobalStateFromWorker(token: string): Promise<GlobalStateSyncResponse> {
  return workerJsonRequest<GlobalStateSyncResponse>("/global-state", token, "GET");
}

export async function updateGlobalStateOnWorker(
  token: string,
  state: GlobalStatePayload,
): Promise<GlobalStateSyncResponse> {
  return workerJsonRequest<GlobalStateSyncResponse>("/global-state", token, "PUT", { state });
}

export interface ScheduleSyncResponse {
  synced: boolean;
  applied?: boolean;
  schedule: ScheduleSyncPayload | null;
}

export async function getScheduleFromWorker(token: string): Promise<ScheduleSyncResponse> {
  return workerJsonRequest<ScheduleSyncResponse>("/schedule", token, "GET");
}

export async function upsertScheduleOnWorker(
  token: string,
  payload: ScheduleSyncPayload,
): Promise<ScheduleSyncResponse> {
  return workerJsonRequest<ScheduleSyncResponse>("/schedule", token, "PUT", payload);
}

export async function deleteScheduleOnWorker(
  token: string,
  deletedAt: string,
): Promise<ScheduleSyncResponse> {
  return workerJsonRequest<ScheduleSyncResponse>(
    `/schedule?deletedAt=${encodeURIComponent(deletedAt)}`,
    token,
    "DELETE",
  );
}

export type FeedbackType = "bug" | "mejora" | "idea";

export interface FeedbackSubmissionPayload {
  type: FeedbackType;
  title: string;
  description: string;
  metadata?: {
    appVersion?: string;
    platform?: string;
    userAgent?: string;
  };
}

export interface FeedbackSubmissionResponse {
  ok: boolean;
  issue: {
    number: number;
    url: string;
    title: string;
  };
}

export async function submitFeedbackOnWorker(
  token: string,
  payload: FeedbackSubmissionPayload,
): Promise<FeedbackSubmissionResponse> {
  const response = await fetch(`${getWorkerBaseUrl()}/feedback`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => null)) as
    | (FeedbackSubmissionResponse & { error?: string })
    | { error?: string }
    | null;

  if (!response.ok) {
    throw new Error(data?.error || `Error al enviar sugerencia (${response.status}).`);
  }

  return data as FeedbackSubmissionResponse;
}
