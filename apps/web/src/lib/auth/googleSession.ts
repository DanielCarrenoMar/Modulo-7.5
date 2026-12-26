import { useSyncExternalStore } from "react";

export const SESSION_REFRESH_BUFFER_MS = 60_000;

const GOOGLE_SESSION_KEY = "modulo7:google-drive-session";
const GOOGLE_OAUTH_STATE_KEY = "modulo7:google-drive-oauth-state";

export class GoogleSessionExpiredError extends Error {
  readonly code = "GOOGLE_SESSION_EXPIRED";

  constructor(
    message: string = "Tu sesión de Google expiró. Vuelve a iniciar sesión en Ajustes → Servicios de Google.",
  ) {
    super(message);
    this.name = "GoogleSessionExpiredError";
  }
}

export const GOOGLE_NOTEBOOK_SCOPE = "https://www.googleapis.com/auth/notebook";

export interface GoogleSession {
  accessToken: string;
  expiresAt: number;
  refreshToken?: string;
  email?: string;
  scope?: string;
}

export interface FetchGoogleAuthUrlOptions {
  includeNotebook?: boolean;
}

export function hasGoogleScope(
  session: GoogleSession | null | undefined,
  requiredScope: string,
): boolean {
  if (!session?.scope) {
    return false;
  }
  return session.scope.split(/\s+/).includes(requiredScope);
}

export interface GoogleSessionManager {
  subscribe: (listener: () => void) => () => void;
  getStored: () => GoogleSession | null;
  setStored: (session: GoogleSession | null) => void;
  getRedirectUri: () => string;
  getOAuthState: () => string | null;
  setOAuthState: (state: string) => void;
  clearOAuthState: () => void;
  fetchAuthUrl: (redirectUri?: string, options?: FetchGoogleAuthUrlOptions) => Promise<string>;
  exchangeAuthCode: (code: string, redirectUri?: string) => Promise<GoogleSession>;
  refreshToken: (refreshToken: string) => Promise<{
    accessToken: string;
    expiresAt: number;
    refreshToken?: string;
    scope?: string;
  }>;
  ensureValid: () => Promise<GoogleSession | null>;
  requireAccessToken: () => Promise<string>;
}

type SessionListener = () => void;
let sessionListeners: SessionListener[] = [];

function notifySessionListeners(): void {
  for (const listener of sessionListeners) {
    listener();
  }
}

export function getWorkerBaseUrl(): string {
  const configured = import.meta.env.VITE_WORKER_BASE_URL;
  if (typeof configured === "string" && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, "");
  }
  return "";
}

function subscribe(listener: SessionListener): () => void {
  sessionListeners = [...sessionListeners, listener];
  const onStorage = () => {
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    sessionListeners = sessionListeners.filter((item) => item !== listener);
    window.removeEventListener("storage", onStorage);
  };
}

let cachedSessionRaw: string | null | undefined;
let cachedSessionParsed: GoogleSession | null = null;

function getStored(): GoogleSession | null {
  const raw = localStorage.getItem(GOOGLE_SESSION_KEY);
  if (raw === cachedSessionRaw) {
    return cachedSessionParsed;
  }
  cachedSessionRaw = raw;
  if (!raw) {
    cachedSessionParsed = null;
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<GoogleSession>;
    if (
      typeof parsed.accessToken === "string" &&
      parsed.accessToken.length > 0 &&
      typeof parsed.expiresAt === "number" &&
      (parsed.expiresAt > Date.now() ||
        (typeof parsed.refreshToken === "string" && parsed.refreshToken.length > 0))
    ) {
      cachedSessionParsed = {
        accessToken: parsed.accessToken,
        expiresAt: parsed.expiresAt,
        ...(typeof parsed.refreshToken === "string" && parsed.refreshToken.length > 0
          ? { refreshToken: parsed.refreshToken }
          : {}),
        ...(typeof parsed.email === "string" ? { email: parsed.email } : {}),
        ...(typeof parsed.scope === "string" && parsed.scope.trim().length > 0
          ? { scope: parsed.scope.trim() }
          : {}),
      };
      return cachedSessionParsed;
    }
  } catch {
    // Ignore malformed session payload
  }
  cachedSessionParsed = null;
  return null;
}

function setStored(session: GoogleSession | null): void {
  if (session) {
    localStorage.setItem(GOOGLE_SESSION_KEY, JSON.stringify(session));
  } else {
    localStorage.removeItem(GOOGLE_SESSION_KEY);
  }
  cachedSessionRaw = undefined;
  notifySessionListeners();
}

function getRedirectUri(): string {
  return `${window.location.origin}/settings/google-drive`;
}

function getOAuthState(): string | null {
  try {
    return sessionStorage.getItem(GOOGLE_OAUTH_STATE_KEY);
  } catch {
    return null;
  }
}

function setOAuthState(state: string): void {
  try {
    sessionStorage.setItem(GOOGLE_OAUTH_STATE_KEY, state);
  } catch {
    // Ignore storage unavailability
  }
}

function clearOAuthState(): void {
  try {
    sessionStorage.removeItem(GOOGLE_OAUTH_STATE_KEY);
  } catch {
    // Ignore storage unavailability
  }
}

async function fetchAuthUrl(
  redirectUri?: string,
  options?: FetchGoogleAuthUrlOptions,
): Promise<string> {
  const endpoint = new URL(`${getWorkerBaseUrl()}/google-drive/auth/url`, window.location.origin);
  const resolvedRedirectUri = redirectUri ?? getRedirectUri();
  endpoint.searchParams.set("redirect_uri", resolvedRedirectUri);
  if (options?.includeNotebook) {
    endpoint.searchParams.set("include_notebook", "true");
  }

  const response = await fetch(endpoint.toString(), {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw Error(`Unable to start Google OAuth (${response.status})`);
  }
  const data = (await response.json()) as { url?: string; state?: string };
  if (!data.url) {
    throw Error("Google OAuth URL missing in response");
  }
  if (typeof data.state === "string" && data.state.length > 0) {
    setOAuthState(data.state);
  }
  return data.url;
}

async function exchangeAuthCode(code: string, redirectUri?: string): Promise<GoogleSession> {
  const response = await fetch(`${getWorkerBaseUrl()}/google-drive/auth/exchange`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      code,
      redirectUri: redirectUri ?? getRedirectUri(),
    }),
  });
  if (!response.ok) {
    throw Error(`Unable to complete Google OAuth (${response.status})`);
  }
  const data = (await response.json()) as Partial<GoogleSession>;
  if (typeof data.accessToken !== "string" || typeof data.expiresAt !== "number") {
    throw Error("Invalid Google OAuth session response");
  }
  return {
    accessToken: data.accessToken,
    expiresAt: data.expiresAt,
    ...(typeof data.refreshToken === "string" && data.refreshToken.length > 0
      ? { refreshToken: data.refreshToken }
      : {}),
    ...(typeof data.email === "string" ? { email: data.email } : {}),
    ...(typeof data.scope === "string" && data.scope.trim().length > 0
      ? { scope: data.scope.trim() }
      : {}),
  };
}

async function refreshToken(refreshTokenValue: string): Promise<{
  accessToken: string;
  expiresAt: number;
  refreshToken?: string;
  scope?: string;
}> {
  const response = await fetch(`${getWorkerBaseUrl()}/google-drive/auth/refresh`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ refreshToken: refreshTokenValue }),
  });
  if (!response.ok) {
    throw Error(`Unable to refresh Google OAuth (${response.status})`);
  }
  const data = (await response.json()) as Partial<GoogleSession>;
  if (typeof data.accessToken !== "string" || typeof data.expiresAt !== "number") {
    throw Error("Invalid Google OAuth refresh response");
  }
  return {
    accessToken: data.accessToken,
    expiresAt: data.expiresAt,
    ...(typeof data.refreshToken === "string" && data.refreshToken.length > 0
      ? { refreshToken: data.refreshToken }
      : {}),
    ...(typeof data.scope === "string" && data.scope.trim().length > 0
      ? { scope: data.scope.trim() }
      : {}),
  };
}

let inFlightSessionRefresh: Promise<GoogleSession | null> | null = null;

async function ensureValid(): Promise<GoogleSession | null> {
  const current = getStored();
  if (!current) {
    return null;
  }
  if (current.expiresAt - SESSION_REFRESH_BUFFER_MS > Date.now()) {
    return current;
  }
  if (!current.refreshToken) {
    setStored(null);
    return null;
  }
  if (inFlightSessionRefresh) {
    return inFlightSessionRefresh;
  }
  const currentRefreshToken = current.refreshToken;
  inFlightSessionRefresh = (async () => {
    try {
      const refreshed = await refreshToken(currentRefreshToken);
      const updatedSession: GoogleSession = {
        accessToken: refreshed.accessToken,
        expiresAt: refreshed.expiresAt,
        refreshToken: refreshed.refreshToken ?? currentRefreshToken,
        ...(current.email ? { email: current.email } : {}),
        ...(refreshed.scope || current.scope ? { scope: refreshed.scope ?? current.scope } : {}),
      };
      setStored(updatedSession);
      return updatedSession;
    } catch {
      setStored(null);
      return null;
    } finally {
      inFlightSessionRefresh = null;
    }
  })();
  return inFlightSessionRefresh;
}

async function requireAccessToken(): Promise<string> {
  const session = await ensureValid();
  if (!session?.accessToken) {
    throw new GoogleSessionExpiredError();
  }
  return session.accessToken;
}

export const googleSession: GoogleSessionManager = {
  subscribe,
  getStored,
  setStored,
  getRedirectUri,
  getOAuthState,
  setOAuthState,
  clearOAuthState,
  fetchAuthUrl,
  exchangeAuthCode,
  refreshToken,
  ensureValid,
  requireAccessToken,
};

export function useGoogleSession(): GoogleSession | null {
  return useSyncExternalStore(subscribe, getStored, () => null);
}
