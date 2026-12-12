import { useSyncExternalStore } from "react";

const DRIVE_DUPLICATION_KEY = "modulo7:google-drive-duplication-enabled";
const DRIVE_LIMIT_MB_KEY = "modulo7:google-drive-limit-mb";
const DEFAULT_DRIVE_LIMIT_MB = 25;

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
