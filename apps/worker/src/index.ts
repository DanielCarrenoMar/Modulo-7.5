export interface WorkerEnv {
  ALLOWED_ORIGINS?: string;
  CANVAS_ORIGIN?: string;
}

export function createWorkerHandler() {
  return {
    async fetch(request: Request, _env: WorkerEnv): Promise<Response> {
      const url = new URL(request.url);

      if (request.method === "GET" && url.pathname === "/health") {
        return Response.json({ ok: true, service: "modulo7-worker" }, { status: 200 });
      }

      return Response.json({ error: "Not Found" }, { status: 404 });
    },
  };
}

export default createWorkerHandler();
