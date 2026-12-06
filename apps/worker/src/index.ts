import { createD1WorkerStore, type WorkerStore } from "./db/repositories.ts";
import type { WebPushDispatchMessage, WorkerEnv, WorkerHandlerDeps } from "./env.ts";
import { handleAiProxy } from "./routes/aiProxy.ts";
import { handleGetAppUpdates } from "./routes/appUpdates.ts";
import { handleCanvasDownload } from "./routes/canvasDownload.ts";
import { handleCanvasProxy } from "./routes/canvasProxy.ts";
import { handleCanvasUpload } from "./routes/canvasUpload.ts";
import {
  handleGoogleDriveAuthExchange,
  handleGoogleDriveAuthRefresh,
  handleGoogleDriveAuthUrl,
} from "./routes/googleDriveAuth.ts";
import { handleHealth } from "./routes/health.ts";
import { handleNotebookProxy } from "./routes/notebookProxy.ts";
import {
  handleCalendarEventDelete,
  handleCalendarEventsSync,
  handleCalendarFeedIcs,
  handleDeleteServerSync,
  handleGetCalendarEvents,
  handleGetPushPreferences,
  handleGetServerSyncStatus,
  handlePushPreferences,
  handlePushSubscribe,
  handleUpdateActivityLastSeen,
  runScheduledNotifications,
} from "./routes/pushAndCalendar.ts";
import { applyCorsHeaders, handleCorsPreflight, resolveAllowedOrigin } from "./security/cors.ts";
import { dispatchWebPush } from "./services/webPush.ts";

export type { WebPushDispatchMessage, WorkerEnv, WorkerHandlerDeps };

function resolveStore(deps: WorkerHandlerDeps, env: WorkerEnv): WorkerStore | null {
  if (deps.store) {
    return deps.store;
  }
  if (env.DB) {
    return createD1WorkerStore(env.DB);
  }
  return null;
}

export function createWorkerHandler(deps: WorkerHandlerDeps = {}) {
  const fetchImpl = deps.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const getNowMs = deps.now ?? (() => Date.now());

  return {
    async fetch(request: Request, env: WorkerEnv = {}): Promise<Response> {
      const url = URL.parse(request.url);
      if (!url) {
        return Response.json({ error: "Bad Request" }, { status: 400 });
      }

      if (request.method.toUpperCase() === "OPTIONS") {
        return handleCorsPreflight(request, env);
      }

      const method = request.method.toUpperCase();
      const allowedOrigin = resolveAllowedOrigin(request, env);
      const store = resolveStore(deps, env);
      const nowMs = getNowMs();
      let response: Response;

      try {
        const feedMatch = url.pathname.match(/^\/calendar\/([^/]+)\.ics$/);

        if (url.pathname === "/health" && method === "GET") {
          response = handleHealth();
        } else if (url.pathname === "/app-updates" && method === "GET") {
          response = store
            ? await handleGetAppUpdates(store, url)
            : Response.json({ error: "D1 store not configured" }, { status: 503 });
        } else if (url.pathname === "/google-drive/auth/url" && method === "GET") {
          response = handleGoogleDriveAuthUrl(url, env);
        } else if (url.pathname === "/google-drive/auth/exchange" && method === "POST") {
          response = await handleGoogleDriveAuthExchange(request, env, fetchImpl, nowMs);
        } else if (url.pathname === "/google-drive/auth/refresh" && method === "POST") {
          response = await handleGoogleDriveAuthRefresh(request, env, fetchImpl, nowMs);
        } else if (url.pathname.startsWith("/notebook/")) {
          response = await handleNotebookProxy(request, url, env, fetchImpl);
        } else if (url.pathname === "/ai/proxy") {
          response = await handleAiProxy(request, fetchImpl);
        } else if (url.pathname === "/canvas/download") {
          response = await handleCanvasDownload(request, url, env, fetchImpl);
        } else if (url.pathname === "/canvas/upload") {
          response = await handleCanvasUpload(request, env, fetchImpl);
        } else if (url.pathname.startsWith("/canvas/api/v1/")) {
          response = await handleCanvasProxy(request, url, env, fetchImpl, store);
        } else if (url.pathname === "/push/subscribe" && method === "POST") {
          response = store
            ? await handlePushSubscribe(request, env, store, fetchImpl, nowMs)
            : Response.json({ error: "D1 store not configured" }, { status: 503 });
        } else if (
          (url.pathname === "/server-sync" || url.pathname === "/push/subscribe") &&
          method === "DELETE"
        ) {
          response = store
            ? await handleDeleteServerSync(request, env, store, fetchImpl)
            : Response.json({ error: "D1 store not configured" }, { status: 503 });
        } else if (url.pathname === "/server-sync" && method === "GET") {
          response = store
            ? await handleGetServerSyncStatus(request, env, store, fetchImpl, nowMs)
            : Response.json({ error: "D1 store not configured" }, { status: 503 });
        } else if (url.pathname === "/activity/last-seen" && method === "PUT") {
          response = store
            ? await handleUpdateActivityLastSeen(request, env, store, fetchImpl, nowMs)
            : Response.json({ error: "D1 store not configured" }, { status: 503 });
        } else if (url.pathname === "/push/preferences" && method === "GET") {
          response = store
            ? await handleGetPushPreferences(request, env, store, fetchImpl)
            : Response.json({ error: "D1 store not configured" }, { status: 503 });
        } else if (url.pathname === "/push/preferences" && method === "PATCH") {
          response = store
            ? await handlePushPreferences(request, env, store, fetchImpl, nowMs)
            : Response.json({ error: "D1 store not configured" }, { status: 503 });
        } else if (url.pathname === "/calendar/events" && method === "GET") {
          response = store
            ? await handleGetCalendarEvents(request, env, store, fetchImpl, nowMs)
            : Response.json({ error: "D1 store not configured" }, { status: 503 });
        } else if (url.pathname === "/calendar/events" && method === "PUT") {
          response = store
            ? await handleCalendarEventsSync(request, env, store, fetchImpl, nowMs)
            : Response.json({ error: "D1 store not configured" }, { status: 503 });
        } else if (url.pathname.startsWith("/calendar/events/") && method === "DELETE") {
          const uid = decodeURIComponent(url.pathname.slice("/calendar/events/".length));
          response = store
            ? await handleCalendarEventDelete(request, uid, env, store, fetchImpl, nowMs)
            : Response.json({ error: "D1 store not configured" }, { status: 503 });
        } else if (feedMatch && (method === "GET" || method === "HEAD")) {
          const feedToken = decodeURIComponent(feedMatch[1] ?? "");
          response = store
            ? await handleCalendarFeedIcs(feedToken, env, store, fetchImpl, nowMs, method)
            : Response.json({ error: "D1 store not configured" }, { status: 503 });
        } else {
          response = Response.json({ error: "Not Found" }, { status: 404 });
        }
      } catch {
        response = Response.json({ error: "Internal Server Error" }, { status: 500 });
      }

      return applyCorsHeaders(response, allowedOrigin);
    },
    async scheduled(_controller: ScheduledController, env: WorkerEnv = {}): Promise<void> {
      const store = resolveStore(deps, env);
      if (!store) {
        return;
      }
      const sendWebPush =
        deps.sendWebPush ??
        ((message: WebPushDispatchMessage) => dispatchWebPush(message, env, fetchImpl));
      await runScheduledNotifications(env, store, fetchImpl, sendWebPush, getNowMs());
    },
  };
}

export default createWorkerHandler();
