import type { ThemePreference } from "@modulo7/shared";
import { useSyncExternalStore } from "react";

const PAT_STORAGE_KEY = "modulo7:pat";
const THEME_STORAGE_KEY = "modulo7:theme";

type StoreListener = () => void;

let listeners: StoreListener[] = [];

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribePreferences(listener: StoreListener): () => void {
  listeners = [...listeners, listener];
  const onStorage = () => {
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners = listeners.filter((item) => item !== listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function getStoredPat(): string | null {
  const value = localStorage.getItem(PAT_STORAGE_KEY)?.trim();
  return value && value.length > 0 ? value : null;
}

export function setStoredPat(token: string | null): void {
  const trimmed = token?.trim() ?? "";
  if (trimmed.length > 0) {
    localStorage.setItem(PAT_STORAGE_KEY, trimmed);
  } else {
    localStorage.removeItem(PAT_STORAGE_KEY);
  }
  notifyListeners();
}

export function getStoredTheme(): ThemePreference {
  const value = localStorage.getItem(THEME_STORAGE_KEY);
  if (value === "light" || value === "dark" || value === "system") {
    return value;
  }
  return "system";
}

export function setStoredTheme(preference: ThemePreference): void {
  localStorage.setItem(THEME_STORAGE_KEY, preference);
  notifyListeners();
}

export function usePat(): string | null {
  return useSyncExternalStore(subscribePreferences, getStoredPat, () => null);
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribePreferences, getStoredTheme, () => "system");
}
