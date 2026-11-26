export interface WorkerEnv {
  ALLOWED_ORIGINS?: string;
  CANVAS_ORIGIN?: string;
}

export interface WorkerHandlerDeps {
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export function createWorkerHandler(_deps: WorkerHandlerDeps = {}) {
  return {
    async fetch(request: Request, _env: WorkerEnv): Promise<Response> {
      const url = URL.parse(request.url);
      if (!url) {
        return Response.json({ error: "Bad Request" }, { status: 400 });
      }

      if (request.method === "GET" && url.pathname === "/health") {
        return Response.json({ ok: true, service: "modulo7-worker" }, { status: 200 });
      }

      return Response.json({ error: "Not Found" }, { status: 404 });
    },
  };
}

export default createWorkerHandler();
