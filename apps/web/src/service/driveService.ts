import { useSyncExternalStore } from "react";

const SESSION_REFRESH_BUFFER_MS = 60_000;
const DRIVE_SESSION_KEY = "modulo7:google-drive-session";
const DRIVE_DUPLICATION_KEY = "modulo7:google-drive-duplication-enabled";
const DRIVE_LIMIT_MB_KEY = "modulo7:google-drive-limit-mb";
const DRIVE_OAUTH_STATE_KEY = "modulo7:google-drive-oauth-state";
const DEFAULT_DRIVE_LIMIT_MB = 25;

export { SESSION_REFRESH_BUFFER_MS };

export interface GoogleDriveSession {
  accessToken: string;
  expiresAt: number;
  refreshToken?: string;
  email?: string;
}

type DriveListener = () => void;
let driveListeners: DriveListener[] = [];

function notifyDriveListeners(): void {
  for (const listener of driveListeners) {
    listener();
  }
}

export function subscribeGoogleDrive(listener: DriveListener): () => void {
  driveListeners = [...driveListeners, listener];
  const onStorage = () => {
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    driveListeners = driveListeners.filter((item) => item !== listener);
    window.removeEventListener("storage", onStorage);
  };
}

let cachedSessionRaw: string | null | undefined;
let cachedSessionParsed: GoogleDriveSession | null = null;

export function getStoredGoogleDriveSession(): GoogleDriveSession | null {
  const raw = localStorage.getItem(DRIVE_SESSION_KEY);
  if (raw === cachedSessionRaw) {
    return cachedSessionParsed;
  }
  cachedSessionRaw = raw;
  if (!raw) {
    cachedSessionParsed = null;
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<GoogleDriveSession>;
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
      };
      return cachedSessionParsed;
    }
  } catch {
    // Ignore malformed session payload
  }
  cachedSessionParsed = null;
  return null;
}

export function setStoredGoogleDriveSession(session: GoogleDriveSession | null): void {
  if (session) {
    localStorage.setItem(DRIVE_SESSION_KEY, JSON.stringify(session));
  } else {
    localStorage.removeItem(DRIVE_SESSION_KEY);
  }
  cachedSessionRaw = undefined;
  notifyDriveListeners();
}

export function useGoogleDriveSession(): GoogleDriveSession | null {
  return useSyncExternalStore(subscribeGoogleDrive, getStoredGoogleDriveSession, () => null);
}

export function getStoredGoogleDriveDuplicationEnabled(): boolean {
  return localStorage.getItem(DRIVE_DUPLICATION_KEY) === "true";
}

export function setStoredGoogleDriveDuplicationEnabled(enabled: boolean): void {
  localStorage.setItem(DRIVE_DUPLICATION_KEY, enabled ? "true" : "false");
  notifyDriveListeners();
}

export function useGoogleDriveDuplicationEnabled(): boolean {
  return useSyncExternalStore(
    subscribeGoogleDrive,
    getStoredGoogleDriveDuplicationEnabled,
    () => false,
  );
}

export function getStoredGoogleDriveLimitMb(): number {
  const raw = localStorage.getItem(DRIVE_LIMIT_MB_KEY);
  if (raw === null) {
    return DEFAULT_DRIVE_LIMIT_MB;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return DEFAULT_DRIVE_LIMIT_MB;
  }
  return parsed;
}

export function setStoredGoogleDriveLimitMb(limitMb: number): void {
  const normalized = Number.isFinite(limitMb) && limitMb >= 0 ? limitMb : DEFAULT_DRIVE_LIMIT_MB;
  localStorage.setItem(DRIVE_LIMIT_MB_KEY, String(normalized));
  notifyDriveListeners();
}

export function useGoogleDriveLimitMb(): number {
  return useSyncExternalStore(
    subscribeGoogleDrive,
    getStoredGoogleDriveLimitMb,
    () => DEFAULT_DRIVE_LIMIT_MB,
  );
}

export function getWorkerBaseUrl(): string {
  const configured = import.meta.env.VITE_WORKER_BASE_URL;
  if (typeof configured === "string" && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, "");
  }
  return "";
}

export function getGoogleDriveRedirectUri(): string {
  return `${window.location.origin}/settings/google-drive`;
}

export function getStoredGoogleDriveOAuthState(): string | null {
  try {
    return sessionStorage.getItem(DRIVE_OAUTH_STATE_KEY);
  } catch {
    return null;
  }
}

export function setStoredGoogleDriveOAuthState(state: string): void {
  try {
    sessionStorage.setItem(DRIVE_OAUTH_STATE_KEY, state);
  } catch {
    // Ignore storage unavailability
  }
}

export function clearStoredGoogleDriveOAuthState(): void {
  try {
    sessionStorage.removeItem(DRIVE_OAUTH_STATE_KEY);
  } catch {
    // Ignore storage unavailability
  }
}
