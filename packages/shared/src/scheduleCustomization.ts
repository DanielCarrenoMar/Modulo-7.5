import type {
  CustomScheduleBlock,
  ScheduleBlockStyle,
  ScheduleCanvasTheme,
  ScheduleCornerStyle,
  ScheduleCustomization,
  ScheduleDayOfWeek,
  ScheduleDecorationPreset,
  ScheduleFieldVisibility,
  ScheduleFontPreset,
  ScheduleGridLineStyle,
} from "./types/domain.ts";

export const SCHEDULE_CANVAS_THEMES: readonly ScheduleCanvasTheme[] = [
  "default",
  "light",
  "dark_solid",
  "dark_themed",
];

export const SCHEDULE_BLOCK_STYLES: readonly ScheduleBlockStyle[] = [
  "pastel",
  "outline",
  "dotted",
  "solid",
];

export const SCHEDULE_CORNER_STYLES: readonly ScheduleCornerStyle[] = ["rounded", "sharp"];

export const SCHEDULE_GRID_LINE_STYLES: readonly ScheduleGridLineStyle[] = [
  "solid",
  "dashed",
  "subtle",
];

export const SCHEDULE_FONT_PRESETS: readonly ScheduleFontPreset[] = [
  "sans",
  "geometric",
  "display_outline",
];

export const SCHEDULE_DECORATION_PRESETS: readonly ScheduleDecorationPreset[] = [
  "none",
  "stars",
  "sparkles",
  "dots",
];

export const MAX_CUSTOM_SCHEDULE_BLOCKS = 60;
export const MAX_SCHEDULE_CUSTOMIZATION_BYTES = 4096;

const VALID_DAYS = new Set<number>([1, 2, 3, 4, 5, 6, 7]);
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DISALLOWED_IMAGE_RE = /data\s*:\s*image|<img\b|blob\s*:|https?:\/\//i;

export const DEFAULT_SCHEDULE_FIELD_VISIBILITY: Readonly<ScheduleFieldVisibility> = {
  showRoom: true,
  showProfessor: true,
  showNrc: true,
  showCompactRoom: true,
};

export const DEFAULT_SCHEDULE_CUSTOMIZATION: Readonly<ScheduleCustomization> = {
  canvasTheme: "default",
  blockStyle: "pastel",
  cornerStyle: "rounded",
  gridLineStyle: "solid",
  fontPreset: "sans",
  decorationPreset: "none",
  fieldVisibility: { ...DEFAULT_SCHEDULE_FIELD_VISIBILITY },
};

export function cloneDefaultScheduleCustomization(): ScheduleCustomization {
  return {
    ...DEFAULT_SCHEDULE_CUSTOMIZATION,
    fieldVisibility: { ...DEFAULT_SCHEDULE_FIELD_VISIBILITY },
  };
}

export function isValidScheduleHexColor(value: string): boolean {
  return HEX_COLOR_RE.test(value.trim());
}

export function containsDisallowedImageData(value: string): boolean {
  return DISALLOWED_IMAGE_RE.test(value);
}

export function parseTimeToMinutes(value: string): number | null {
  const match = TIME_RE.exec(value.trim());
  if (!match) {
    return null;
  }
  const hours = Number.parseInt(match[1] ?? "", 10);
  const minutes = Number.parseInt(match[2] ?? "", 10);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
    return null;
  }
  return hours * 60 + minutes;
}

function sanitizeText(raw: unknown, maxLength: number): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || containsDisallowedImageData(trimmed)) {
    return null;
  }
  return trimmed.slice(0, maxLength);
}

function pickEnum<T extends string>(raw: unknown, allowed: readonly T[], fallback: T): T {
  return typeof raw === "string" && (allowed as readonly string[]).includes(raw)
    ? (raw as T)
    : fallback;
}

export function sanitizeScheduleCustomization(raw: unknown): ScheduleCustomization {
  const base = cloneDefaultScheduleCustomization();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return base;
  }
  const obj = raw as Record<string, unknown>;
  const rawVisibility =
    obj.fieldVisibility && typeof obj.fieldVisibility === "object"
      ? (obj.fieldVisibility as Record<string, unknown>)
      : null;

  return {
    canvasTheme: pickEnum(obj.canvasTheme, SCHEDULE_CANVAS_THEMES, base.canvasTheme),
    blockStyle: pickEnum(obj.blockStyle, SCHEDULE_BLOCK_STYLES, base.blockStyle),
    cornerStyle: pickEnum(obj.cornerStyle, SCHEDULE_CORNER_STYLES, base.cornerStyle),
    gridLineStyle: pickEnum(obj.gridLineStyle, SCHEDULE_GRID_LINE_STYLES, base.gridLineStyle),
    fontPreset: pickEnum(obj.fontPreset, SCHEDULE_FONT_PRESETS, base.fontPreset),
    decorationPreset: pickEnum(
      obj.decorationPreset,
      SCHEDULE_DECORATION_PRESETS,
      base.decorationPreset,
    ),
    fieldVisibility: {
      showRoom:
        typeof rawVisibility?.showRoom === "boolean"
          ? rawVisibility.showRoom
          : base.fieldVisibility.showRoom,
      showProfessor:
        typeof rawVisibility?.showProfessor === "boolean"
          ? rawVisibility.showProfessor
          : base.fieldVisibility.showProfessor,
      showNrc:
        typeof rawVisibility?.showNrc === "boolean"
          ? rawVisibility.showNrc
          : base.fieldVisibility.showNrc,
      showCompactRoom:
        typeof rawVisibility?.showCompactRoom === "boolean"
          ? rawVisibility.showCompactRoom
          : base.fieldVisibility.showCompactRoom,
    },
  };
}

export function hasDisallowedImagePayload(raw: unknown): boolean {
  if (!raw) {
    return false;
  }
  try {
    const serialized = JSON.stringify(raw);
    return containsDisallowedImageData(serialized);
  } catch {
    return true;
  }
}

export function sanitizeCustomScheduleBlock(raw: unknown): CustomScheduleBlock | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const id = sanitizeText(obj.id, 80);
  const title = sanitizeText(obj.title, 80);
  const dayOfWeek = typeof obj.dayOfWeek === "number" ? obj.dayOfWeek : Number.NaN;
  const startTime = typeof obj.startTime === "string" ? obj.startTime.trim() : "";
  const endTime = typeof obj.endTime === "string" ? obj.endTime.trim() : "";
  const parsedStart = parseTimeToMinutes(startTime);
  const parsedEnd = parseTimeToMinutes(endTime);
  const startMinutes =
    typeof obj.startMinutes === "number" && Number.isFinite(obj.startMinutes)
      ? obj.startMinutes
      : (parsedStart ?? Number.NaN);
  const endMinutes =
    typeof obj.endMinutes === "number" && Number.isFinite(obj.endMinutes)
      ? obj.endMinutes
      : (parsedEnd ?? Number.NaN);

  if (
    !id ||
    !title ||
    !VALID_DAYS.has(dayOfWeek) ||
    !TIME_RE.test(startTime) ||
    !TIME_RE.test(endTime) ||
    !Number.isFinite(startMinutes) ||
    !Number.isFinite(endMinutes) ||
    startMinutes < 0 ||
    endMinutes > 24 * 60 ||
    endMinutes <= startMinutes
  ) {
    return null;
  }

  const room = sanitizeText(obj.room, 40);
  const secondaryText = sanitizeText(obj.secondaryText, 80);
  const rawColor = typeof obj.color === "string" ? obj.color.trim() : "";
  const color = rawColor && isValidScheduleHexColor(rawColor) ? rawColor : null;

  return {
    id,
    title,
    dayOfWeek: dayOfWeek as ScheduleDayOfWeek,
    startTime,
    endTime,
    startMinutes,
    endMinutes,
    room,
    secondaryText,
    color,
  };
}

export function sanitizeCustomScheduleBlocks(raw: unknown): CustomScheduleBlock[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: CustomScheduleBlock[] = [];
  const seenIds = new Set<string>();
  for (const item of raw) {
    if (result.length >= MAX_CUSTOM_SCHEDULE_BLOCKS) {
      break;
    }
    const clean = sanitizeCustomScheduleBlock(item);
    if (clean && !seenIds.has(clean.id)) {
      seenIds.add(clean.id);
      result.push(clean);
    }
  }
  return result;
}
