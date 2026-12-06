import type { WorkerEnv } from "../env.ts";

const NOTEBOOK_API_BASE = "https://notebook.googleapis.com/v1";
const NOTEBOOK_UPLOAD_BASE = "https://notebook.googleapis.com/upload/v1";

interface GoogleApiErrorBody {
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get("Authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  return token && token.length > 0 ? token : null;
}

function mapNotebookUpstreamError(status: number, rawBody: string): string {
  let upstreamMessage = "";
  try {
    const parsed = JSON.parse(rawBody) as GoogleApiErrorBody;
    upstreamMessage = parsed.error?.message?.trim() ?? "";
  } catch {
    upstreamMessage = rawBody.trim();
  }

  if (status === 401) {
    return "Tu sesión de Google expiró. Vuelve a iniciar sesión en Ajustes → Servicios de Google.";
  }

  if (status === 403) {
    if (/scope|insufficient|permission/i.test(upstreamMessage)) {
      return "Tu cuenta de Google no tiene permisos para Gemini Notebook o usa Google Workspace (solo cuentas personales en Public Preview). Vuelve a iniciar sesión en Ajustes → Servicios de Google.";
    }
    return "Acceso denegado por Gemini Notebook API. Verifica que uses una cuenta personal de Google (no Workspace) y vuelve a iniciar sesión en Ajustes → Servicios de Google.";
  }

  if (status === 404 && /account not found/i.test(upstreamMessage)) {
    return "Debes iniciar sesión al menos una vez en notebooklm.google.com con tu cuenta de Google antes de crear cuadernos desde la app.";
  }

  return upstreamMessage || `Error de Gemini Notebook API (HTTP ${status}).`;
}

async function forwardToNotebookApi(
  targetUrl: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const upstreamRes = await fetchImpl(targetUrl, init);
  const text = await upstreamRes.text();

  if (!upstreamRes.ok) {
    const message = mapNotebookUpstreamError(upstreamRes.status, text);
    return Response.json({ error: message }, { status: upstreamRes.status });
  }

  try {
    const data = JSON.parse(text) as unknown;
    return Response.json(data, { status: upstreamRes.status });
  } catch {
    return new Response(text, {
      status: upstreamRes.status,
      headers: { "Content-Type": "application/json" },
    });
  }
}

export async function handleNotebookProxy(
  request: Request,
  url: URL,
  env: WorkerEnv,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const projectId = env.GOOGLE_CLOUD_PROJECT_ID?.trim();
  if (!projectId) {
    return Response.json(
      { error: "Gemini Notebook API project not configured (GOOGLE_CLOUD_PROJECT_ID)" },
      { status: 503 },
    );
  }

  const accessToken = extractBearerToken(request);
  if (!accessToken) {
    return Response.json({ error: "Google OAuth access token is required" }, { status: 401 });
  }

  const method = request.method.toUpperCase();
  const baseHeaders: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    "x-goog-user-project": projectId,
  };

  if (url.pathname === "/notebook/notebooks" && method === "POST") {
    const bodyText = await request.text();
    return forwardToNotebookApi(
      `${NOTEBOOK_API_BASE}/notebooks`,
      {
        method: "POST",
        headers: {
          ...baseHeaders,
          "Content-Type": "application/json",
        },
        body: bodyText,
      },
      fetchImpl,
    );
  }

  const uploadMatch = url.pathname.match(/^\/notebook\/notebooks\/([^/]+)\/sources\/upload$/);
  if (uploadMatch && method === "POST") {
    const notebookId = decodeURIComponent(uploadMatch[1] ?? "");
    if (!notebookId) {
      return Response.json({ error: "Notebook ID is required" }, { status: 400 });
    }
    const displayName = url.searchParams.get("displayName")?.trim() || "Fuente";
    const contentType = request.headers.get("Content-Type")?.trim() || "application/octet-stream";
    const bodyBuffer = await request.arrayBuffer();

    const targetUrl = new URL(
      `${NOTEBOOK_UPLOAD_BASE}/notebooks/${encodeURIComponent(notebookId)}/sources:upload`,
    );
    targetUrl.searchParams.set("uploadType", "media");
    targetUrl.searchParams.set("source.displayName", displayName);

    return forwardToNotebookApi(
      targetUrl.toString(),
      {
        method: "POST",
        headers: {
          ...baseHeaders,
          "Content-Type": contentType,
        },
        body: bodyBuffer,
      },
      fetchImpl,
    );
  }

  const createSourceMatch = url.pathname.match(/^\/notebook\/notebooks\/([^/]+)\/sources$/);
  if (createSourceMatch && method === "POST") {
    const notebookId = decodeURIComponent(createSourceMatch[1] ?? "");
    if (!notebookId) {
      return Response.json({ error: "Notebook ID is required" }, { status: 400 });
    }
    const bodyText = await request.text();
    return forwardToNotebookApi(
      `${NOTEBOOK_API_BASE}/notebooks/${encodeURIComponent(notebookId)}/sources`,
      {
        method: "POST",
        headers: {
          ...baseHeaders,
          "Content-Type": "application/json",
        },
        body: bodyText,
      },
      fetchImpl,
    );
  }

  return Response.json({ error: "Not Found" }, { status: 404 });
}
