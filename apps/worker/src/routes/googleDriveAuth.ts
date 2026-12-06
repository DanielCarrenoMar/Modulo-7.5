import type { WorkerEnv } from "../env.ts";

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_ENDPOINT = "https://www.googleapis.com/oauth2/v2/userinfo";
const GOOGLE_DRIVE_SCOPES = [
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/notebook",
].join(" ");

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

export function handleGoogleDriveAuthUrl(url: URL, env: WorkerEnv): Response {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    return Response.json({ error: "Google Drive OAuth client not configured" }, { status: 503 });
  }

  const redirectUri = resolveRedirectUri(url.searchParams.get("redirect_uri"), env);
  if (!redirectUri) {
    return Response.json({ error: "Invalid or missing redirect_uri" }, { status: 400 });
  }

  const state = crypto.randomUUID();
  const authUrl = new URL(GOOGLE_AUTH_ENDPOINT);
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", GOOGLE_DRIVE_SCOPES);
  authUrl.searchParams.set("include_granted_scopes", "true");
  authUrl.searchParams.set("access_type", "offline");
  authUrl.searchParams.set("prompt", "consent");
  authUrl.searchParams.set("state", state);

  return Response.json({ url: authUrl.toString(), state });
}

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleUserInfoResponse {
  email?: string;
}

export async function handleGoogleDriveAuthExchange(
  request: Request,
  env: WorkerEnv,
  fetchImpl: typeof fetch,
  nowMs: number,
): Promise<Response> {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return Response.json(
      { error: "Google Drive OAuth credentials not configured" },
      { status: 503 },
    );
  }

  let body: { code?: unknown; redirectUri?: unknown };
  try {
    body = (await request.json()) as { code?: unknown; redirectUri?: unknown };
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!code) {
    return Response.json({ error: "Authorization code is required" }, { status: 400 });
  }

  const requestedRedirectUri = typeof body.redirectUri === "string" ? body.redirectUri : undefined;
  const redirectUri = resolveRedirectUri(requestedRedirectUri, env);
  if (!redirectUri) {
    return Response.json({ error: "Invalid or missing redirectUri" }, { status: 400 });
  }

  const form = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });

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
    return Response.json(
      {
        error:
          tokenData.error_description ?? tokenData.error ?? "Google OAuth token exchange failed",
      },
      { status: tokenRes.ok ? 502 : 400 },
    );
  }

  const expiresInSec =
    typeof tokenData.expires_in === "number" && Number.isFinite(tokenData.expires_in)
      ? tokenData.expires_in
      : 3600;
  const expiresAt = nowMs + expiresInSec * 1000;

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

  return Response.json({
    accessToken: tokenData.access_token,
    expiresAt,
    ...(typeof tokenData.refresh_token === "string" && tokenData.refresh_token.length > 0
      ? { refreshToken: tokenData.refresh_token }
      : {}),
    ...(email ? { email } : {}),
  });
}

export async function handleGoogleDriveAuthRefresh(
  request: Request,
  env: WorkerEnv,
  fetchImpl: typeof fetch,
  nowMs: number,
): Promise<Response> {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return Response.json(
      { error: "Google Drive OAuth credentials not configured" },
      { status: 503 },
    );
  }

  let body: { refreshToken?: unknown };
  try {
    body = (await request.json()) as { refreshToken?: unknown };
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const refreshToken = typeof body.refreshToken === "string" ? body.refreshToken.trim() : "";
  if (!refreshToken) {
    return Response.json({ error: "Refresh token is required" }, { status: 400 });
  }

  const form = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });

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
    return Response.json(
      {
        error:
          tokenData.error_description ?? tokenData.error ?? "Google OAuth token refresh failed",
      },
      { status: tokenRes.ok ? 502 : 401 },
    );
  }

  const expiresInSec =
    typeof tokenData.expires_in === "number" && Number.isFinite(tokenData.expires_in)
      ? tokenData.expires_in
      : 3600;
  const expiresAt = nowMs + expiresInSec * 1000;

  return Response.json({
    accessToken: tokenData.access_token,
    expiresAt,
    ...(typeof tokenData.refresh_token === "string" && tokenData.refresh_token.length > 0
      ? { refreshToken: tokenData.refresh_token }
      : {}),
  });
}
