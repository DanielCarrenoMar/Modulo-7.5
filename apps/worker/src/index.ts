import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { WorkerHonoEnv } from "./appEnv.ts";
import { createD1WorkerStore, type WorkerStore } from "./db/repositories.ts";
import type { WebPushDispatchMessage, WorkerEnv, WorkerHandlerDeps } from "./env.ts";
import {
  methodNotAllowed,
  requireCanvasAuth,
  requireStore,
  trackAnonymousPresence,
} from "./middleware.ts";
import { handleAiProxy } from "./routes/aiProxy.ts";
import { handleGetAppUpdates } from "./routes/appUpdates.ts";
import { handleCanvasDownload } from "./routes/canvasDownload.ts";
import { handleCanvasProxy } from "./routes/canvasProxy.ts";
import { handleCanvasUpload } from "./routes/canvasUpload.ts";
import { feedbackRoutes } from "./routes/feedback.ts";
import { googleDriveAuthRoutes } from "./routes/googleDriveAuth.ts";
import { handleHealth } from "./routes/health.ts";
import { notebookRoutes } from "./routes/notebookProxy.ts";
import { pushAndCalendarRoutes, runScheduledNotifications } from "./routes/pushAndCalendar.ts";
import { scheduleRoutes } from "./routes/schedule.ts";
import { createWorkerCorsMiddleware } from "./security/cors.ts";
import {
  createPresenceRecorder,
  flushAnonymousPresenceMetrics,
} from "./services/anonymousPresence.ts";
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
  const presenceRecorder = createPresenceRecorder();

  const app = new Hono<WorkerHonoEnv>();

  app.use("*", createWorkerCorsMiddleware());
  app.use("*", async (c, next) => {
    const resolvedSendWebPush =
      deps.sendWebPush ??
      ((message: WebPushDispatchMessage) => dispatchWebPush(message, c.env, fetchImpl));
    c.set("fetchImpl", fetchImpl);
    c.set("nowMs", getNowMs());
    c.set("store", resolveStore(deps, c.env));
    c.set("sendWebPush", resolvedSendWebPush);
    c.set("presenceRecorder", presenceRecorder);
    await next();
  });

  app.get("/health", handleHealth);
  app.get("/app-updates", requireStore, handleGetAppUpdates);

  app.route("/google-drive/auth", googleDriveAuthRoutes);
  app.route("/notebook", notebookRoutes);

  const jsonSyncBodyLimit = bodyLimit({
    maxSize: 512 * 1024,
    onError: (c) => c.json({ error: "Payload Too Large" }, 413),
  });
  const aiProxyBodyLimit = bodyLimit({
    maxSize: 2 * 1024 * 1024,
    onError: (c) => c.json({ error: "Payload Too Large" }, 413),
  });

  app.post("/ai/proxy", aiProxyBodyLimit, requireCanvasAuth, handleAiProxy);
  app.all("/ai/proxy", methodNotAllowed);

  app.use("/push/subscribe", jsonSyncBodyLimit);
  app.use("/calendar/events", jsonSyncBodyLimit);
  app.use("/global-state", jsonSyncBodyLimit);
  app.use("/schedule", jsonSyncBodyLimit);
  app.use("/feedback", jsonSyncBodyLimit);

  app.get("/canvas/download", handleCanvasDownload);
  app.all("/canvas/download", methodNotAllowed);

  app.post("/canvas/upload", handleCanvasUpload);
  app.all("/canvas/upload", methodNotAllowed);

  app.use("/canvas/api/v1/*", trackAnonymousPresence);
  app.all("/canvas/api/v1/*", handleCanvasProxy);

  app.route("/", pushAndCalendarRoutes);
  app.route("/schedule", scheduleRoutes);
  app.route("/feedback", feedbackRoutes);

  app.notFound((c) => c.json({ error: "Not Found" }, 404));
  app.onError((_err, c) => c.json({ error: "Internal Server Error" }, 500));

  return {
    async fetch(
      request: Request,
      env: WorkerEnv = {},
      ctx?: ExecutionContext,
    ): Promise<Response> {
      return app.fetch(request, env, ctx);
    },
    async scheduled(_controller: ScheduledController, env: WorkerEnv = {}): Promise<void> {
      const store = resolveStore(deps, env);
      if (!store) {
        return;
      }
      const nowMs = getNowMs();
      await flushAnonymousPresenceMetrics(store, nowMs);
      const sendWebPush =
        deps.sendWebPush ??
        ((message: WebPushDispatchMessage) => dispatchWebPush(message, env, fetchImpl));
      await runScheduledNotifications(env, store, fetchImpl, sendWebPush, nowMs);
    },
  };
}

export default createWorkerHandler();
