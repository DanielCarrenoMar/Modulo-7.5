import type { CSSProperties, ReactNode } from "react";
import { MemoryRouter } from "react-router";
import {
  derivePaletteCssVariables,
  isPaletteDark,
  PREDEFINED_PALETTES,
  type LocalPalette,
} from "../../../apps/web/src/lib/ui/theme/palettes.ts";

export function getPresetPalette(id: string): LocalPalette {
  return (
    PREDEFINED_PALETTES.find((palette) => palette.id === id) ?? PREDEFINED_PALETTES[0]!
  );
}

export function getPaletteCssStyle(paletteId: string): CSSProperties {
  const palette = getPresetPalette(paletteId);
  return derivePaletteCssVariables(palette.tokens) as CSSProperties;
}

interface RealAppFrameProps {
  paletteId?: string;
  mobileWidth?: number;
  targetWidth?: number;
  route?: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}

/**
 * Mounts authentic @modulo7/web mobile components inside a crisp scaled frame
 * with real CSS custom properties from palettes.ts and a MemoryRouter context.
 */
export function RealAppFrame({
  paletteId = "preset-mar",
  mobileWidth = 404,
  targetWidth = 808,
  route = "/",
  className = "",
  style,
  children,
}: RealAppFrameProps) {
  const palette = getPresetPalette(paletteId);
  const dark = isPaletteDark(palette);
  const scale = targetWidth / mobileWidth;
  const paletteVars = derivePaletteCssVariables(palette.tokens) as CSSProperties;

  return (
    <MemoryRouter initialEntries={[route]}>
      <div
        data-palette={palette.id}
        className={`m75-real-shell ${dark ? "dark" : ""} ${className}`}
        style={{
          ...paletteVars,
          width: `${mobileWidth}px`,
          transform: `scale(${scale})`,
          transformOrigin: "top left",
          ...style,
        }}
      >
        {children}
      </div>
    </MemoryRouter>
  );
}
