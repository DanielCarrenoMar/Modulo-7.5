import type { ThemePreference } from "@modulo7/shared";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import {
  getStoredCustomPalettes,
  getStoredTheme,
  setStoredActivePaletteId,
  setStoredTheme,
  useActivePaletteId,
  useCustomPalettes,
  useThemePreference,
} from "../preferences/preferencesStore.ts";
import {
  applyPaletteToDocument,
  findPaletteById,
  isPaletteDark,
  type LocalPalette,
} from "./palettes.ts";

const DARK_MEDIA_QUERY = "(prefers-color-scheme: dark)";

function getSystemPrefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(DARK_MEDIA_QUERY).matches;
}

function subscribeSystemTheme(listener: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mediaQuery = window.matchMedia(DARK_MEDIA_QUERY);
  mediaQuery.addEventListener("change", listener);
  return () => {
    mediaQuery.removeEventListener("change", listener);
  };
}

export function resolveIsDark(preference: ThemePreference, systemPrefersDark: boolean): boolean {
  if (preference === "dark") {
    return true;
  }
  if (preference === "light") {
    return false;
  }
  return systemPrefersDark;
}

export function applyThemePreference(preference: ThemePreference): void {
  setStoredTheme(preference);
  const isDark = resolveIsDark(preference, getSystemPrefersDark());
  document.documentElement.classList.toggle("dark", isDark);
}

export function applyActivePalettePreference(
  paletteId: string | null,
  customPalettesOverride?: readonly LocalPalette[],
): void {
  setStoredActivePaletteId(paletteId);
  const customPalettes = customPalettesOverride ?? getStoredCustomPalettes();
  const palette = findPaletteById(paletteId, customPalettes);
  applyPaletteToDocument(palette);
  const isDark = palette
    ? isPaletteDark(palette)
    : resolveIsDark(getStoredTheme(), getSystemPrefersDark());
  document.documentElement.classList.toggle("dark", isDark);
}

export function useIsDarkMode(): boolean {
  const preference = useThemePreference();
  const activePaletteId = useActivePaletteId();
  const customPalettes = useCustomPalettes();
  const systemPrefersDark = useSyncExternalStore(
    subscribeSystemTheme,
    getSystemPrefersDark,
    () => false,
  );
  const activePalette = findPaletteById(activePaletteId, customPalettes);
  return activePalette
    ? isPaletteDark(activePalette)
    : resolveIsDark(preference, systemPrefersDark);
}

interface ThemeProviderProps {
  children: ReactNode;
}

export function ThemeProvider({ children }: ThemeProviderProps) {
  const activePaletteId = useActivePaletteId();
  const customPalettes = useCustomPalettes();
  const activePalette = findPaletteById(activePaletteId, customPalettes);
  const isDark = useIsDarkMode();

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
  }, [isDark]);

  useEffect(() => {
    applyPaletteToDocument(activePalette);
  }, [activePalette]);

  return children;
}
