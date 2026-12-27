import { MODULO7_ORIGIN, type WebPushSubscriptionPayload } from "@modulo7/shared";
import type { WorkerStore } from "./db/repositories.ts";

export interface WorkerEnv {
  ALLOWED_ORIGINS?: string;
  CANVAS_ORIGIN?: string;
  DB?: D1Database;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  GOOGLE_CLOUD_PROJECT_ID?: string;
  TOKEN_ENCRYPTION_KEY?: string;
  ANALYTICS_HMAC_SECRET?: string;
  GITHUB_FEEDBACK_TOKEN?: string;
  GITHUB_FEEDBACK_REPO?: string;
}

export interface WebPushDispatchMessage {
  subscription: WebPushSubscriptionPayload;
  payload: {
    kind: "grade_update" | "assignment_update" | "file_update" | "due_reminder" | "chat_message";
    title: string;
    body: string;
    tag: string;
    url?: string;
    data?: Record<string, unknown>;
  };
}

export interface WorkerHandlerDeps {
  fetchImpl?: typeof fetch;
  now?: () => number;
  store?: WorkerStore;
  sendWebPush?: (message: WebPushDispatchMessage) => Promise<void>;
}

export function resolveCanvasOrigin(env: WorkerEnv): string {
  const configured = env.CANVAS_ORIGIN?.trim();
  if (!configured) {
    return MODULO7_ORIGIN;
  }
  const parsed = URL.parse(configured);
  if (!parsed || (parsed.protocol !== "https:" && parsed.protocol !== "http:")) {
    return MODULO7_ORIGIN;
  }
  return parsed.origin;
}
