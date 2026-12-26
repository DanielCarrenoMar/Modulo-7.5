import { Hono, type Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { WorkerHonoEnv } from "../appEnv.ts";
import { extractBearerToken } from "../middleware.ts";

const NOTEBOOK_API_BASE = "https://notebook.googleapis.com/v1";
const NOTEBOOK_UPLOAD_BASE = "https://notebook.googleapis.com/upload/v1";

interface GoogleApiErrorBody {
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

interface MappedNotebookError {
  message: string;
  code?: string;
}

function mapNotebookUpstreamError(status: number, rawBody: string): MappedNotebookError {
  let upstreamMessage = "";
  try {
    const parsed = JSON.parse(rawBody) as GoogleApiErrorBody;
    upstreamMessage = parsed.error?.message?.trim() ?? "";
  } catch {
    upstreamMessage = rawBody.trim();
  }

  if (status === 401) {
    return {
      message:
        "Tu sesión de Google expiró. Vuelve a iniciar sesión en Ajustes → Servicios de Google.",
    };
  }

  if (status === 403) {
    const isWorkspaceError = /WORKSPACE_ACCOUNT_NOT_SUPPORTED|workspace/i.test(rawBody);
    const code = isWorkspaceError ? "WORKSPACE_ACCOUNT_NOT_SUPPORTED" : undefined;

    if (/scope|insufficient|permission/i.test(upstreamMessage)) {
      const scopeCode = code ?? "INSUFFICIENT_NOTEBOOK_SCOPE";
      return {
        message:
          "Tu cuenta de Google no tiene permisos para Gemini Notebook o usa Google Workspace (solo cuentas personales en Public Preview). Vuelve a iniciar sesión en Ajustes → Servicios de Google.",
        code: scopeCode,
      };
    }
    return {
      message:
        "Acceso denegado por Gemini Notebook API. Verifica que uses una cuenta personal de Google (no Workspace) y vuelve a iniciar sesión en Ajustes → Servicios de Google.",
      ...(code ? { code } : {}),
    };
  }

  if (status === 404 && /account not found/i.test(upstreamMessage)) {
    return {
      message:
        "Debes iniciar sesión al menos una vez en notebooklm.google.com con tu cuenta de Google antes de crear cuadernos desde la app.",
    };
  }

  return { message: upstreamMessage || `Error de Gemini Notebook API (HTTP ${status}).` };
}

async function forwardToNotebookApi(
  c: Context<WorkerHonoEnv>,
  targetUrl: string,
  init: RequestInit,
): Promise<Response> {
  const upstreamRes = await c.get("fetchImpl")(targetUrl, init);
  const text = await upstreamRes.text();
  const status = upstreamRes.status as ContentfulStatusCode;

  if (!upstreamRes.ok) {
    const mapped = mapNotebookUpstreamError(upstreamRes.status, text);
    return c.json({ error: mapped.message, ...(mapped.code ? { code: mapped.code } : {}) }, status);
  }

  try {
    const data = JSON.parse(text) as unknown;
    return c.json(data, status);
  } catch {
    return c.body(text, status, { "Content-Type": "application/json" });
  }
}

export const notebookRoutes = new Hono<WorkerHonoEnv>();

notebookRoutes.use("*", async (c, next) => {
  const projectId = c.env.GOOGLE_CLOUD_PROJECT_ID?.trim();
  if (!projectId) {
    return c.json(
      { error: "Gemini Notebook API project not configured (GOOGLE_CLOUD_PROJECT_ID)" },
      503,
    );
  }

  const accessToken = extractBearerToken(c);
  if (!accessToken) {
    return c.json({ error: "Google OAuth access token is required" }, 401);
  }

  c.set("notebookAuth", { projectId, accessToken });
  await next();
});

notebookRoutes.post("/notebooks", async (c) => {
  const { projectId, accessToken } = c.get("notebookAuth");
  const bodyText = await c.req.text();
  return forwardToNotebookApi(c, `${NOTEBOOK_API_BASE}/notebooks`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "x-goog-user-project": projectId,
      "Content-Type": "application/json",
    },
    body: bodyText,
  });
});

notebookRoutes.post("/notebooks/:notebookId/sources/upload", async (c) => {
  const { projectId, accessToken } = c.get("notebookAuth");
  const notebookId = c.req.param("notebookId");
  if (!notebookId) {
    return c.json({ error: "Notebook ID is required" }, 400);
  }

  const displayName = c.req.query("displayName")?.trim() || "Fuente";
  const contentType = c.req.header("Content-Type")?.trim() || "application/octet-stream";
  const bodyBuffer = await c.req.arrayBuffer();

  const targetUrl = new URL(
    `${NOTEBOOK_UPLOAD_BASE}/notebooks/${encodeURIComponent(notebookId)}/sources:upload`,
  );
  targetUrl.searchParams.set("uploadType", "media");
  targetUrl.searchParams.set("source.displayName", displayName);

  return forwardToNotebookApi(c, targetUrl.toString(), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "x-goog-user-project": projectId,
      "Content-Type": contentType,
    },
    body: bodyBuffer,
  });
});

notebookRoutes.post("/notebooks/:notebookId/sources", async (c) => {
  const { projectId, accessToken } = c.get("notebookAuth");
  const notebookId = c.req.param("notebookId");
  if (!notebookId) {
    return c.json({ error: "Notebook ID is required" }, 400);
  }

  const bodyText = await c.req.text();
  return forwardToNotebookApi(
    c,
    `${NOTEBOOK_API_BASE}/notebooks/${encodeURIComponent(notebookId)}/sources`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "x-goog-user-project": projectId,
        "Content-Type": "application/json",
      },
      body: bodyText,
    },
  );
});
