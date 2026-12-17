const FALLBACK_COURSE_COLORS = [
  "#3463A7",
  "#1B77AD",
  "#2A7F62",
  "#7C3AED",
  "#C25E00",
  "#B83280",
  "#3F6212",
  "#0E7490",
] as const;

const HEX_COLOR_PATTERN = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function normalizeHexColor(value: string | undefined): string | null {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  if (!HEX_COLOR_PATTERN.test(trimmed)) {
    return null;
  }
  return trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
}

function parseHexRgb(hex: string): { r: number; g: number; b: number } | null {
  const normalized = normalizeHexColor(hex);
  if (!normalized) {
    return null;
  }
  const raw = normalized.slice(1);
  if (raw.length === 3) {
    const r = Number.parseInt(`${raw[0]}${raw[0]}`, 16);
    const g = Number.parseInt(`${raw[1]}${raw[1]}`, 16);
    const b = Number.parseInt(`${raw[2]}${raw[2]}`, 16);
    return { r, g, b };
  }
  if (raw.length === 6 || raw.length === 8) {
    const r = Number.parseInt(raw.slice(0, 2), 16);
    const g = Number.parseInt(raw.slice(2, 4), 16);
    const b = Number.parseInt(raw.slice(4, 6), 16);
    return { r, g, b };
  }
  return null;
}

export function isLightCourseColor(hexColor: string): boolean {
  const rgb = parseHexRgb(hexColor);
  if (!rgb) {
    return false;
  }
  const luminance = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
  return luminance > 0.62;
}

export function buildCourseHeaderGradient(hexColor: string): string {
  return `linear-gradient(90deg, color-mix(in srgb, ${hexColor} 92%, #000000) 0%, ${hexColor} 52%, color-mix(in srgb, ${hexColor} 80%, #ffffff) 100%)`;
}

export function resolveDefaultCourseColor(courseId: number): string {
  const index = Math.abs(courseId) % FALLBACK_COURSE_COLORS.length;
  return FALLBACK_COURSE_COLORS[index] ?? FALLBACK_COURSE_COLORS[0];
}

export function resolveCourseColor(
  courseId: number,
  customColors?: Record<string, string>,
  localColors?: Readonly<Record<string, string>>,
): string {
  const localColor = normalizeHexColor(localColors?.[`course_${courseId}`]);
  if (localColor) {
    return localColor;
  }
  const canvasColor = normalizeHexColor(customColors?.[`course_${courseId}`]);
  if (canvasColor) {
    return canvasColor;
  }
  return resolveDefaultCourseColor(courseId);
}
