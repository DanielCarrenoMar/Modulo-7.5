export interface PaletteCoreTokens {
  surfaceBg: string;
  surfaceCard: string;
  textPrimary: string;
  brandPrimary: string;
  brandSecondary: string;
  danger: string;
}

export interface LocalPalette {
  id: string;
  name: string;
  isCustom: boolean;
  isDark?: boolean;
  tokens: PaletteCoreTokens;
}

export const PALETTE_CSS_TOKEN_NAMES = [
  "--surface-bg",
  "--surface-card",
  "--surface-elevated",
  "--surface-border",
  "--text-primary",
  "--text-secondary",
  "--brand-primary",
  "--brand-primary-hover",
  "--brand-primary-fg",
  "--brand-secondary",
  "--brand-secondary-hover",
  "--brand-secondary-soft",
  "--brand-secondary-border",
  "--danger",
  "--danger-soft",
  "--danger-border",
  "--accent",
] as const;

export type PaletteCssTokenName = (typeof PALETTE_CSS_TOKEN_NAMES)[number];

export const DEFAULT_CUSTOM_PALETTE_TOKENS: PaletteCoreTokens = {
  surfaceBg: "#f4f6f8",
  surfaceCard: "#ffffff",
  textPrimary: "#243442",
  brandPrimary: "#3463a7",
  brandSecondary: "#1b77ad",
  danger: "#d62927",
};

export const PREDEFINED_PALETTES: readonly LocalPalette[] = [
  {
    id: "preset-claro",
    name: "Claro",
    isCustom: false,
    isDark: false,
    tokens: {
      surfaceBg: "#f5f6f7",
      surfaceCard: "#ffffff",
      textPrimary: "#334452",
      brandPrimary: "#3463a7",
      brandSecondary: "#1b77ad",
      danger: "#d62927",
    },
  },
  {
    id: "preset-oscuro",
    name: "Oscuro",
    isCustom: false,
    isDark: true,
    tokens: {
      surfaceBg: "#0f141a",
      surfaceCard: "#161e26",
      textPrimary: "#f1f5f9",
      brandPrimary: "#5282c6",
      brandSecondary: "#3b9ad1",
      danger: "#ea5452",
    },
  },
  {
    id: "preset-ucab-oro",
    name: "UCAB Dorado",
    isCustom: false,
    isDark: false,
    tokens: {
      surfaceBg: "#f7f5f0",
      surfaceCard: "#ffffff",
      textPrimary: "#2b261d",
      brandPrimary: "#9a6b16",
      brandSecondary: "#1b77ad",
      danger: "#c8372d",
    },
  },
  {
    id: "preset-caribe-azul",
    name: "Caribe Azul",
    isCustom: false,
    isDark: false,
    tokens: {
      surfaceBg: "#f2f8fa",
      surfaceCard: "#ffffff",
      textPrimary: "#1b3340",
      brandPrimary: "#0e7490",
      brandSecondary: "#0284c7",
      danger: "#dc2626",
    },
  },
  {
    id: "preset-noche-avila",
    name: "Noche Ávila",
    isCustom: false,
    isDark: true,
    tokens: {
      surfaceBg: "#0d151b",
      surfaceCard: "#142029",
      textPrimary: "#eef5fa",
      brandPrimary: "#38bdf8",
      brandSecondary: "#2dd4bf",
      danger: "#f87171",
    },
  },
];

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

function parseHexColor(hex: string): RgbColor | null {
  const cleaned = hex.trim().replace(/^#/, "");
  if (cleaned.length === 3) {
    const r = Number.parseInt(`${cleaned[0]}${cleaned[0]}`, 16);
    const g = Number.parseInt(`${cleaned[1]}${cleaned[1]}`, 16);
    const b = Number.parseInt(`${cleaned[2]}${cleaned[2]}`, 16);
    if ([r, g, b].some(Number.isNaN)) {
      return null;
    }
    return { r, g, b };
  }
  if (cleaned.length === 6 || cleaned.length === 8) {
    const r = Number.parseInt(cleaned.slice(0, 2), 16);
    const g = Number.parseInt(cleaned.slice(2, 4), 16);
    const b = Number.parseInt(cleaned.slice(4, 6), 16);
    if ([r, g, b].some(Number.isNaN)) {
      return null;
    }
    return { r, g, b };
  }
  return null;
}

function toHexByte(value: number): string {
  const clamped = Math.max(0, Math.min(255, Math.round(value)));
  return clamped.toString(16).padStart(2, "0");
}

function mixHexColors(firstHex: string, secondHex: string, firstWeight: number): string {
  const first = parseHexColor(firstHex);
  const second = parseHexColor(secondHex);
  if (!first || !second) {
    return firstHex;
  }
  const weight = Math.max(0, Math.min(1, firstWeight));
  const inverse = 1 - weight;
  return `#${toHexByte(first.r * weight + second.r * inverse)}${toHexByte(
    first.g * weight + second.g * inverse,
  )}${toHexByte(first.b * weight + second.b * inverse)}`;
}

function relativeLuminance(hex: string): number {
  const rgb = parseHexColor(hex);
  if (!rgb) {
    return 0.5;
  }
  return (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
}

export function isPaletteDark(palette: LocalPalette): boolean {
  if (typeof palette.isDark === "boolean") {
    return palette.isDark;
  }
  return relativeLuminance(palette.tokens.surfaceBg) < 0.45;
}

export function derivePaletteCssVariables(
  tokens: PaletteCoreTokens,
): Record<PaletteCssTokenName, string> {
  const isDarkSurface = relativeLuminance(tokens.surfaceBg) < 0.45;
  const hoverTarget = isDarkSurface ? "#ffffff" : "#000000";
  const brandPrimaryFg = relativeLuminance(tokens.brandPrimary) > 0.62 ? "#0f172a" : "#ffffff";

  return {
    "--surface-bg": tokens.surfaceBg,
    "--surface-card": tokens.surfaceCard,
    "--surface-elevated": mixHexColors(
      tokens.textPrimary,
      tokens.surfaceCard,
      isDarkSurface ? 0.12 : 0.06,
    ),
    "--surface-border": mixHexColors(
      tokens.textPrimary,
      tokens.surfaceCard,
      isDarkSurface ? 0.24 : 0.16,
    ),
    "--text-primary": tokens.textPrimary,
    "--text-secondary": mixHexColors(tokens.textPrimary, tokens.surfaceCard, 0.72),
    "--brand-primary": tokens.brandPrimary,
    "--brand-primary-hover": mixHexColors(tokens.brandPrimary, hoverTarget, 0.86),
    "--brand-primary-fg": brandPrimaryFg,
    "--brand-secondary": tokens.brandSecondary,
    "--brand-secondary-hover": mixHexColors(tokens.brandSecondary, hoverTarget, 0.86),
    "--brand-secondary-soft": mixHexColors(
      tokens.brandSecondary,
      tokens.surfaceCard,
      isDarkSurface ? 0.18 : 0.12,
    ),
    "--brand-secondary-border": mixHexColors(
      tokens.brandSecondary,
      tokens.surfaceCard,
      isDarkSurface ? 0.38 : 0.28,
    ),
    "--danger": tokens.danger,
    "--danger-soft": mixHexColors(tokens.danger, tokens.surfaceCard, isDarkSurface ? 0.16 : 0.1),
    "--danger-border": mixHexColors(tokens.danger, tokens.surfaceCard, isDarkSurface ? 0.38 : 0.3),
    "--accent": tokens.brandSecondary,
  };
}

export function clearPaletteFromDocument(): void {
  if (typeof document === "undefined") {
    return;
  }
  const root = document.documentElement;
  for (const tokenName of PALETTE_CSS_TOKEN_NAMES) {
    root.style.removeProperty(tokenName);
  }
  root.removeAttribute("data-palette");
}

export function applyPaletteToDocument(palette: LocalPalette | null): void {
  if (typeof document === "undefined") {
    return;
  }
  if (!palette) {
    clearPaletteFromDocument();
    return;
  }
  const root = document.documentElement;
  const cssVars = derivePaletteCssVariables(palette.tokens);
  for (const tokenName of PALETTE_CSS_TOKEN_NAMES) {
    root.style.setProperty(tokenName, cssVars[tokenName]);
  }
  root.setAttribute("data-palette", palette.id);
}

export function findPaletteById(
  paletteId: string | null,
  customPalettes: readonly LocalPalette[],
): LocalPalette | null {
  if (!paletteId) {
    return null;
  }
  return (
    PREDEFINED_PALETTES.find((palette) => palette.id === paletteId) ??
    customPalettes.find((palette) => palette.id === paletteId) ??
    null
  );
}

export function createCustomPaletteId(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `custom-${slug || "paleta"}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
