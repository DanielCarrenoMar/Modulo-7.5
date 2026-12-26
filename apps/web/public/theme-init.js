(() => {
  try {
    const THEME_KEY = "modulo7:theme";
    const ACTIVE_PALETTE_KEY = "modulo7:active-palette-id";
    const CUSTOM_PALETTES_KEY = "modulo7:custom-palettes";

    const PRESET_PALETTES = {
      "preset-claro": {
        isDark: false,
        surfaceBg: "#ebf3fc",
        surfaceCard: "#ffffff",
        textPrimary: "#334452",
      },
      "preset-oscuro": {
        isDark: true,
        surfaceBg: "#17212b",
        surfaceCard: "#212b36",
        textPrimary: "#f0f4f8",
      },
      "preset-vibrante": {
        isDark: false,
        surfaceBg: "#f9f5eb",
        surfaceCard: "#ffffff",
        textPrimary: "#002b5b",
      },
      "preset-mar": {
        isDark: false,
        surfaceBg: "#cff0ea",
        surfaceCard: "#ffffff",
        textPrimary: "#0c3b45",
      },
      "preset-espacio": {
        isDark: true,
        surfaceBg: "#05060e",
        surfaceCard: "#12163a",
        textPrimary: "#f3e8ff",
      },
    };

    const relativeLuminance = (hex) => {
      if (typeof hex !== "string") return 0.5;
      const cleaned = hex.trim().replace(/^#/, "");
      let r;
      let g;
      let b;
      if (cleaned.length === 3) {
        r = Number.parseInt(cleaned[0] + cleaned[0], 16);
        g = Number.parseInt(cleaned[1] + cleaned[1], 16);
        b = Number.parseInt(cleaned[2] + cleaned[2], 16);
      } else if (cleaned.length === 6 || cleaned.length === 8) {
        r = Number.parseInt(cleaned.slice(0, 2), 16);
        g = Number.parseInt(cleaned.slice(2, 4), 16);
        b = Number.parseInt(cleaned.slice(4, 6), 16);
      } else {
        return 0.5;
      }
      if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
        return 0.5;
      }
      return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    };

    const findActivePalette = (paletteId) => {
      if (!paletteId) return null;
      if (Object.prototype.hasOwnProperty.call(PRESET_PALETTES, paletteId)) {
        return { id: paletteId, ...PRESET_PALETTES[paletteId] };
      }
      const rawCustom = localStorage.getItem(CUSTOM_PALETTES_KEY);
      if (!rawCustom) return null;
      const parsed = JSON.parse(rawCustom);
      if (!Array.isArray(parsed)) return null;
      const match = parsed.find(
        (item) =>
          item &&
          typeof item === "object" &&
          item.id === paletteId &&
          item.tokens &&
          typeof item.tokens === "object",
      );
      if (!match) return null;
      return {
        id: match.id,
        isDark:
          typeof match.isDark === "boolean"
            ? match.isDark
            : relativeLuminance(match.tokens.surfaceBg) < 0.45,
        surfaceBg: match.tokens.surfaceBg,
        surfaceCard: match.tokens.surfaceCard,
        textPrimary: match.tokens.textPrimary,
      };
    };

    const root = document.documentElement;
    const rawPaletteId = localStorage.getItem(ACTIVE_PALETTE_KEY);
    const paletteId = rawPaletteId ? rawPaletteId.trim() : "";
    const activePalette = findActivePalette(paletteId);

    if (activePalette) {
      root.classList.toggle("dark", Boolean(activePalette.isDark));
      if (typeof activePalette.surfaceBg === "string") {
        root.style.setProperty("--surface-bg", activePalette.surfaceBg);
      }
      if (typeof activePalette.surfaceCard === "string") {
        root.style.setProperty("--surface-card", activePalette.surfaceCard);
      }
      if (typeof activePalette.textPrimary === "string") {
        root.style.setProperty("--text-primary", activePalette.textPrimary);
      }
      root.setAttribute("data-palette", activePalette.id);
      return;
    }

    const theme = localStorage.getItem(THEME_KEY);
    const isDark =
      theme === "dark"
        ? true
        : theme === "light"
          ? false
          : typeof window.matchMedia === "function" &&
            window.matchMedia("(prefers-color-scheme: dark)").matches;

    root.classList.toggle("dark", isDark);
  } catch {
    // Ignore storage/parsing errors and let ThemeProvider apply defaults.
  }
})();
