import { Hono } from "hono";
import type { WorkerHonoEnv } from "../appEnv.ts";
import type { WorkerEnv } from "../env.ts";

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_ENDPOINT = "https://www.googleapis.com/oauth2/v2/userinfo";
const GOOGLE_BASE_SCOPES = [
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/userinfo.email",
];
const GOOGLE_NOTEBOOK_SCOPE = "https://www.googleapis.com/auth/notebook";

function resolveRequestedScopes(includeNotebook: boolean): string {
  return includeNotebook
    ? [...GOOGLE_BASE_SCOPES, GOOGLE_NOTEBOOK_SCOPE].join(" ")
    : GOOGLE_BASE_SCOPES.join(" ");
}

function isAllowedRedirectUri(candidate: string, env: WorkerEnv): boolean {
  const configured = env.GOOGLE_REDIRECT_URI?.trim();
  if (configured && candidate === configured) {
    return true;
  }

  const parsed = URL.parse(candidate);
  if (!parsed || parsed.pathname !== "/settings/google-drive") {
    return false;
  }

  const allowedOrigins = (env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  return allowedOrigins.includes(parsed.origin);
}

function resolveRedirectUri(requested: string | null | undefined, env: WorkerEnv): string | null {
  const trimmed = requested?.trim();
  if (trimmed) {
    return isAllowedRedirectUri(trimmed, env) ? trimmed : null;
  }
  const configured = env.GOOGLE_REDIRECT_URI?.trim();
  return configured && configured.length > 0 ? configured : null;
}

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GoogleUserInfoResponse {
  email?: string;
}

export const googleDriveAuthRoutes = new Hono<WorkerHonoEnv>();

googleDriveAuthRoutes.get("/url", (c) => {
  const clientId = c.env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    return c.json({ error: "Google Drive OAuth client not configured" }, 503);
  }

  const redirectUri = resolveRedirectUri(c.req.query("redirect_uri"), c.env);
  if (!redirectUri) {
    return c.json({ error: "Invalid or missing redirect_uri" }, 400);
  }

  const includeNotebook = c.req.query("include_notebook") === "true";
  const state = crypto.randomUUID();
  const authUrl = new URL(GOOGLE_AUTH_ENDPOINT);
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", resolveRequestedScopes(includeNotebook));
  authUrl.searchParams.set("include_granted_scopes", "true");
  authUrl.searchParams.set("access_type", "offline");
  authUrl.searchParams.set("prompt", "consent");
  authUrl.searchParams.set("state", state);

  return c.json({ url: authUrl.toString(), state });
});

googleDriveAuthRoutes.post("/exchange", async (c) => {
  const clientId = c.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = c.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return c.json({ error: "Google Drive OAuth credentials not configured" }, 503);
  }

  let body: { code?: unknown; redirectUri?: unknown };
  try {
    body = await c.req.json<{ code?: unknown; redirectUri?: unknown }>();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!code) {
    return c.json({ error: "Authorization code is required" }, 400);
  }

  const requestedRedirectUri = typeof body.redirectUri === "string" ? body.redirectUri : undefined;
  const redirectUri = resolveRedirectUri(requestedRedirectUri, c.env);
  if (!redirectUri) {
    return c.json({ error: "Invalid or missing redirectUri" }, 400);
  }

  const form = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });

  const fetchImpl = c.get("fetchImpl");
  const tokenRes = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: form.toString(),
  });

  const tokenData = (await tokenRes.json().catch(() => ({}))) as GoogleTokenResponse;
  if (!tokenRes.ok || !tokenData.access_token) {
    return c.json(
      {
        error:
          tokenData.error_description ?? tokenData.error ?? "Google OAuth token exchange failed",
      },
      tokenRes.ok ? 502 : 400,
    );
  }

  const expiresInSec =
    typeof tokenData.expires_in === "number" && Number.isFinite(tokenData.expires_in)
      ? tokenData.expires_in
      : 3600;
  const expiresAt = c.get("nowMs") + expiresInSec * 1000;

  let email: string | undefined;
  try {
    const userInfoRes = await fetchImpl(GOOGLE_USERINFO_ENDPOINT, {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: "application/json",
      },
    });
    if (userInfoRes.ok) {
      const userInfo = (await userInfoRes.json()) as GoogleUserInfoResponse;
      if (typeof userInfo.email === "string" && userInfo.email.length > 0) {
        email = userInfo.email;
      }
    }
  } catch {
    // Email lookup is best-effort.
  }

  return c.json({
    accessToken: tokenData.access_token,
    expiresAt,
    ...(typeof tokenData.refresh_token === "string" && tokenData.refresh_token.length > 0
      ? { refreshToken: tokenData.refresh_token }
      : {}),
    ...(typeof tokenData.scope === "string" && tokenData.scope.trim().length > 0
      ? { scope: tokenData.scope.trim() }
      : {}),
    ...(email ? { email } : {}),
  });
});

googleDriveAuthRoutes.post("/refresh", async (c) => {
  const clientId = c.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = c.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return c.json({ error: "Google Drive OAuth credentials not configured" }, 503);
  }

  let body: { refreshToken?: unknown };
  try {
    body = await c.req.json<{ refreshToken?: unknown }>();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  const refreshToken = typeof body.refreshToken === "string" ? body.refreshToken.trim() : "";
  if (!refreshToken) {
    return c.json({ error: "Refresh token is required" }, 400);
  }

  const form = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });

  const tokenRes = await c.get("fetchImpl")(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: form.toString(),
  });

  const tokenData = (await tokenRes.json().catch(() => ({}))) as GoogleTokenResponse;
  if (!tokenRes.ok || !tokenData.access_token) {
    return c.json(
      {
        error:
          tokenData.error_description ?? tokenData.error ?? "Google OAuth token refresh failed",
      },
      tokenRes.ok ? 502 : 401,
    );
  }

  const expiresInSec =
    typeof tokenData.expires_in === "number" && Number.isFinite(tokenData.expires_in)
      ? tokenData.expires_in
      : 3600;
  const expiresAt = c.get("nowMs") + expiresInSec * 1000;

  return c.json({
    accessToken: tokenData.access_token,
    expiresAt,
    ...(typeof tokenData.refresh_token === "string" && tokenData.refresh_token.length > 0
      ? { refreshToken: tokenData.refresh_token }
      : {}),
    ...(typeof tokenData.scope === "string" && tokenData.scope.trim().length > 0
      ? { scope: tokenData.scope.trim() }
      : {}),
  });
});
