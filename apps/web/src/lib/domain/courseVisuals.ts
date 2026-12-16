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
