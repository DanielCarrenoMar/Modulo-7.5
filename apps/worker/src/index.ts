import type { WebPushDispatchMessage, WorkerEnv, WorkerHandlerDeps } from "./env.ts";
import { handleCanvasDownload } from "./routes/canvasDownload.ts";
import { handleCanvasProxy } from "./routes/canvasProxy.ts";
import { handleHealth } from "./routes/health.ts";
import { applyCorsHeaders, handleCorsPreflight, resolveAllowedOrigin } from "./security/cors.ts";

export type { WebPushDispatchMessage, WorkerEnv, WorkerHandlerDeps };

export function createWorkerHandler(deps: WorkerHandlerDeps = {}) {
  const fetchImpl = deps.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));

  return {
    async fetch(request: Request, env: WorkerEnv = {}): Promise<Response> {
      const url = URL.parse(request.url);
      if (!url) {
        return Response.json({ error: "Bad Request" }, { status: 400 });
      }

      if (request.method.toUpperCase() === "OPTIONS") {
        return handleCorsPreflight(request, env);
      }

      const allowedOrigin = resolveAllowedOrigin(request, env);
      let response: Response;

      if (url.pathname === "/health" && request.method.toUpperCase() === "GET") {
        response = handleHealth();
      } else if (url.pathname === "/canvas/download") {
        response = await handleCanvasDownload(request, url, env, fetchImpl);
      } else if (url.pathname.startsWith("/canvas/api/v1/")) {
        response = await handleCanvasProxy(request, url, env, fetchImpl);
      } else {
        response = Response.json({ error: "Not Found" }, { status: 404 });
      }

      return applyCorsHeaders(response, allowedOrigin);
    },
    async scheduled(_controller: ScheduledController, _env: WorkerEnv = {}): Promise<void> {
      throw Error("Not implemented");
    },
  };
}

export default createWorkerHandler();
