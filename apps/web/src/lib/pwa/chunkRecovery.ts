import { lazy, type ComponentType, type LazyExoticComponent } from "react";

export const CHUNK_RELOAD_STORAGE_KEY = "modulo7:chunk_reload_at";
export const CHUNK_RELOAD_COOLDOWN_MS = 30_000;

const CHUNK_ERROR_PATTERNS = [
  "failed to fetch dynamically imported module",
  "importing a module script failed",
  "error loading dynamically imported module",
  "expected a javascript-or-wasm module script",
  "chunkloaderror",
];

function extractErrorMessage(error: unknown): string {
  if (typeof error === "string") {
    return error;
  }
  if (error && typeof error === "object") {
    const maybeMessage = (error as { message?: unknown }).message;
    const maybeName = (error as { name?: unknown }).name;
    return [
      typeof maybeName === "string" ? maybeName : "",
      typeof maybeMessage === "string" ? maybeMessage : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  return "";
}

export function isChunkLoadError(error: unknown): boolean {
  const message = extractErrorMessage(error).toLowerCase();
  if (!message) {
    return false;
  }
  return CHUNK_ERROR_PATTERNS.some((pattern) => message.includes(pattern));
}

function canAttemptChunkReload(now: number): boolean {
  try {
    const raw = window.sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY);
    if (!raw) {
      return true;
    }
    const previous = Number(raw);
    return !Number.isFinite(previous) || now - previous >= CHUNK_RELOAD_COOLDOWN_MS;
  } catch {
    return true;
  }
}

function markChunkReloadAttempt(now: number): void {
  try {
    window.sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
  } catch {
    // Ignore sessionStorage restrictions in private mode.
  }
}

export async function tryRecoverFromChunkError(error: unknown): Promise<boolean> {
  if (typeof window === "undefined" || !isChunkLoadError(error)) {
    return false;
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return false;
  }

  const now = Date.now();
  if (!canAttemptChunkReload(now)) {
    return false;
  }

  markChunkReloadAttempt(now);

  try {
    if (typeof navigator !== "undefined" && navigator.serviceWorker?.getRegistration) {
      const registration = await Promise.race([
        navigator.serviceWorker.getRegistration(),
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 500)),
      ]);
      if (registration) {
        await Promise.race([
          registration.update().catch(() => undefined),
          new Promise<void>((resolve) => setTimeout(resolve, 500)),
        ]);
      }
    }
  } catch {
    // Reload even if service worker update check fails.
  }

  window.location.reload();
  return true;
}

export function lazyWithChunkRecovery<P extends object>(
  loader: () => Promise<{ default: ComponentType<P> }>,
): LazyExoticComponent<ComponentType<P>> {
  return lazy(async () => {
    try {
      return await loader();
    } catch (error) {
      await tryRecoverFromChunkError(error);
      throw error;
    }
  });
}
