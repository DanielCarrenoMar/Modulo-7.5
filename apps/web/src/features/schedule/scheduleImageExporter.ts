import {
  SCHEDULE_DAY_LABELS,
  type CustomScheduleBlock,
  type MatchedScheduleBlock,
  type ScheduleBlockStyle,
  type ScheduleCanvasTheme,
  type ScheduleCustomization,
  type ScheduleDayOfWeek,
  type ScheduleDecorationPreset,
  type ScheduleGridLineStyle,
} from "@modulo7/shared";
import { isLightCourseColor } from "../../lib/domain/courseVisuals.ts";

const ROW_HEIGHT_PX = 52;
const HEADER_HEIGHT_PX = 34;
const TIME_COL_WIDTH_PX = 68;
const DAY_COL_WIDTH_PX = 160;
const BASE_WEEKDAYS: readonly ScheduleDayOfWeek[] = [1, 2, 3, 4, 5];
const DEFAULT_FREE_BLOCK_COLOR = "#64748B";
const DEFAULT_COURSE_COLOR = "#3463A7";

interface HtmlInCanvasContext2D extends CanvasRenderingContext2D {
  drawElementImage?: (
    element: Element,
    dx: number,
    dy: number,
    dWidth?: number,
    dHeight?: number,
  ) => void;
}

interface DrawableCanvasElement extends HTMLCanvasElement {
  onpaint: ((this: GlobalEventHandlers, ev: Event) => unknown) | null;
}

export interface ExportSchedulePngInput {
  blocks: readonly MatchedScheduleBlock[];
  customBlocks: readonly CustomScheduleBlock[];
  customization: ScheduleCustomization;
  getCourseColor: (courseId: number) => string;
  sourceElement?: HTMLElement | null;
  pixelRatio?: number;
}

export type ScheduleExportMethod = "html-in-canvas" | "canvas-2d";

export interface SchedulePngExportResult {
  blob: Blob;
  method: ScheduleExportMethod;
}

export type ShareScheduleResult = "shared" | "cancelled" | "downloaded";

export function supportsHtmlInCanvas(): boolean {
  if (typeof window === "undefined" || typeof CanvasRenderingContext2D === "undefined") {
    return false;
  }
  return "drawElementImage" in CanvasRenderingContext2D.prototype;
}

function formatHourRangeLabel(hour24: number): [string, string] {
  const format12 = (h: number) => {
    const mod = h % 12;
    return mod === 0 ? 12 : mod;
  };
  const nextHour24 = hour24 + 1;
  const suffix = nextHour24 >= 12 && nextHour24 < 24 ? "pm" : "am";
  return [`${format12(hour24)}:00 -`, `${format12(nextHour24)}:00${suffix}`];
}

function resolveVisualEndMinutes(startMinutes: number, endMinutes: number): number {
  const remainder = endMinutes % 60;
  if (remainder >= 45 && remainder <= 59) {
    return endMinutes + (60 - remainder);
  }
  return Math.max(startMinutes + 30, endMinutes);
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob !== "function") {
      reject(new Error("El navegador no soporta exportar imágenes PNG."));
      return;
    }
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("No se pudo generar la imagen PNG del horario."));
      }
    }, "image/png");
  });
}

function resolveCssVar(name: string, fallback: string): string {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") {
    return fallback;
  }
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

interface ExportCanvasPalette {
  bg: string;
  headerBg: string;
  headerText: string;
  stickyBg: string;
  gridBorder: string;
  timeText: string;
  cardBorder: string;
  isDark: boolean;
}

function getExportPalette(theme: ScheduleCanvasTheme): ExportCanvasPalette {
  switch (theme) {
    case "light":
      return {
        bg: "#FFFFFF",
        headerBg: "#F8FAFC",
        headerText: "#334155",
        stickyBg: "#F8FAFC",
        gridBorder: "rgba(148, 163, 184, 0.35)",
        timeText: "#64748B",
        cardBorder: "#E2E8F0",
        isDark: false,
      };
    case "dark_solid":
      return {
        bg: "#0B0F17",
        headerBg: "#111827",
        headerText: "#E4E4E7",
        stickyBg: "#0F172A",
        gridBorder: "rgba(148, 163, 184, 0.25)",
        timeText: "#A1A1AA",
        cardBorder: "#3F3F46",
        isDark: true,
      };
    case "dark_themed":
      return {
        bg: "#0F1021",
        headerBg: "#161733",
        headerText: "#E0E7FF",
        stickyBg: "#14152E",
        gridBorder: "rgba(165, 180, 252, 0.24)",
        timeText: "rgba(199, 210, 254, 0.8)",
        cardBorder: "rgba(129, 140, 248, 0.3)",
        isDark: true,
      };
    case "default":
    default: {
      const bg = resolveCssVar("--surface-card", "#FFFFFF");
      const isDark = isLightCourseColor(bg) === false && bg.startsWith("#");
      return {
        bg,
        headerBg: resolveCssVar("--surface-elevated", isDark ? "#1E293B" : "#F8FAFC"),
        headerText: resolveCssVar("--text-primary", isDark ? "#F8FAFC" : "#0F172A"),
        stickyBg: resolveCssVar("--surface-elevated", isDark ? "#1E293B" : "#F8FAFC"),
        gridBorder: resolveCssVar("--surface-border", isDark ? "#334155" : "#E2E8F0"),
        timeText: resolveCssVar("--text-secondary", isDark ? "#94A3B8" : "#64748B"),
        cardBorder: resolveCssVar("--surface-border", isDark ? "#334155" : "#E2E8F0"),
        isDark,
      };
    }
  }
}

function parseHexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const cleaned = hex.trim().replace(/^#/, "");
  if (cleaned.length === 3) {
    const r = Number.parseInt(`${cleaned[0]}${cleaned[0]}`, 16);
    const g = Number.parseInt(`${cleaned[1]}${cleaned[1]}`, 16);
    const b = Number.parseInt(`${cleaned[2]}${cleaned[2]}`, 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return { r, g, b };
    }
    return null;
  }
  if (cleaned.length === 6) {
    const r = Number.parseInt(cleaned.slice(0, 2), 16);
    const g = Number.parseInt(cleaned.slice(2, 4), 16);
    const b = Number.parseInt(cleaned.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return { r, g, b };
    }
  }
  return null;
}

function mixHex(a: string, b: string, weightA: number): string {
  const rgbA = parseHexToRgb(a);
  const rgbB = parseHexToRgb(b);
  if (!rgbA || !rgbB) {
    return a;
  }
  const wB = 1 - weightA;
  const r = Math.round(rgbA.r * weightA + rgbB.r * wB);
  const g = Math.round(rgbA.g * weightA + rgbB.g * wB);
  const bl = Math.round(rgbA.b * weightA + rgbB.b * wB);
  return `rgb(${r}, ${g}, ${bl})`;
}

function rgbaFromHex(hex: string, alpha: number): string {
  const rgb = parseHexToRgb(hex);
  if (!rgb) {
    return hex;
  }
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (radius === 0) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  fill: string,
): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(cx, cy - outerR);
  ctx.lineTo(cx + innerR, cy - innerR);
  ctx.lineTo(cx + outerR, cy);
  ctx.lineTo(cx + innerR, cy + innerR);
  ctx.lineTo(cx, cy + outerR);
  ctx.lineTo(cx - innerR, cy + innerR);
  ctx.lineTo(cx - outerR, cy);
  ctx.lineTo(cx - innerR, cy - innerR);
  ctx.closePath();
  ctx.fill();
}

function drawDecorations(
  ctx: CanvasRenderingContext2D,
  preset: ScheduleDecorationPreset,
  width: number,
  height: number,
  isDark: boolean,
): void {
  if (preset === "none") {
    return;
  }
  const color = isDark ? "rgba(255,255,255,0.6)" : "rgba(52,99,167,0.42)";
  const softColor = isDark ? "rgba(199,210,254,0.35)" : "rgba(52,99,167,0.22)";

  if (preset === "dots") {
    ctx.fillStyle = softColor;
    for (let y = 4; y < height; y += 24) {
      for (let x = 4; x < width; x += 24) {
        ctx.beginPath();
        ctx.arc(x, y, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return;
  }

  if (preset === "sparkles") {
    for (let oy = 0; oy < height; oy += 160) {
      for (let ox = 0; ox < width; ox += 180) {
        drawFourPointStar(ctx, ox + 28, oy + 29, 11, 3, color);
        drawFourPointStar(ctx, ox + 138, oy + 70, 14, 4, softColor);
        drawFourPointStar(ctx, ox + 74, oy + 131, 9, 2.5, color);
      }
    }
    return;
  }

  // stars
  for (let oy = 0; oy < height; oy += 180) {
    for (let ox = 0; ox < width; ox += 220) {
      drawFourPointStar(ctx, ox + 36, oy + 34, 12, 3.2, color);
      drawFourPointStar(ctx, ox + 168, oy + 131, 13, 3.5, color);
      const dots: Array<[number, number, number, string]> = [
        [ox + 118, oy + 34, 2.2, color],
        [ox + 192, oy + 52, 1.6, softColor],
        [ox + 72, oy + 112, 2, softColor],
        [ox + 24, oy + 152, 1.5, color],
        [ox + 148, oy + 16, 1.4, softColor],
      ];
      for (const [dx, dy, r, fill] of dots) {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(dx, dy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

function getBlockColors(
  blockColor: string,
  blockStyle: ScheduleBlockStyle,
  canvasTheme: ScheduleCanvasTheme,
  palette: ExportCanvasPalette,
): {
  bg: string;
  border: string;
  borderWidth: number;
  borderDash?: number[];
  title: string;
  meta: string;
  sub: string;
} {
  const isDarkCanvas = canvasTheme === "dark_solid" || canvasTheme === "dark_themed";
  const isLightColor = isLightCourseColor(blockColor);

  if (blockStyle === "solid") {
    return {
      bg: blockColor,
      border: "rgba(255,255,255,0.22)",
      borderWidth: 1,
      title: isLightColor ? "#0F172A" : "#FFFFFF",
      meta: isLightColor ? "rgba(15,23,42,0.85)" : "rgba(255,255,255,0.92)",
      sub: isLightColor ? "rgba(30,41,59,0.8)" : "rgba(255,255,255,0.82)",
    };
  }

  if (blockStyle === "outline") {
    return {
      bg: isDarkCanvas ? "#0F172A" : canvasTheme === "light" ? "#FFFFFF" : palette.bg,
      border: blockColor,
      borderWidth: 2,
      title: isDarkCanvas ? mixHex(blockColor, "#FFFFFF", 0.8) : blockColor,
      meta: isDarkCanvas ? "#E4E4E7" : canvasTheme === "light" ? "#334155" : palette.headerText,
      sub: isDarkCanvas ? "#A1A1AA" : canvasTheme === "light" ? "#64748B" : palette.timeText,
    };
  }

  if (blockStyle === "dotted") {
    const baseMixTarget =
      canvasTheme === "light" ? "#FFFFFF" : isDarkCanvas ? "#0F172A" : palette.bg;
    const ratio = isDarkCanvas ? 0.16 : 0.1;
    return {
      bg: mixHex(blockColor, baseMixTarget, ratio),
      border: blockColor,
      borderWidth: 2,
      borderDash: [2, 3],
      title: isDarkCanvas ? mixHex(blockColor, "#FFFFFF", 0.8) : blockColor,
      meta: isDarkCanvas ? "#E4E4E7" : canvasTheme === "light" ? "#334155" : palette.headerText,
      sub: isDarkCanvas ? "#A1A1AA" : canvasTheme === "light" ? "#64748B" : palette.timeText,
    };
  }

  // pastel
  const baseMixTarget = canvasTheme === "light" ? "#FFFFFF" : isDarkCanvas ? "#111827" : palette.bg;
  const ratio = isDarkCanvas ? 0.24 : canvasTheme === "light" ? 0.18 : 0.16;
  return {
    bg: mixHex(blockColor, baseMixTarget, ratio),
    border: rgbaFromHex(blockColor, isDarkCanvas ? 0.55 : 0.45),
    borderWidth: 1,
    title: isDarkCanvas ? "#FAFAFA" : canvasTheme === "light" ? "#0F172A" : palette.headerText,
    meta: isDarkCanvas ? "#E4E4E7" : canvasTheme === "light" ? "#1E293B" : palette.headerText,
    sub: isDarkCanvas
      ? "rgba(212,212,216,0.85)"
      : canvasTheme === "light"
        ? "#475569"
        : palette.timeText,
  };
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [];
  }
  const lines: string[] = [];
  let current = words[0] ?? "";
  for (let i = 1; i < words.length; i += 1) {
    const word = words[i] ?? "";
    const candidate = `${current} ${word}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        return lines;
      }
      current = word;
    }
  }
  if (lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function truncateLine(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) {
    return text;
  }
  const ellipsis = "…";
  let result = text;
  while (result.length > 1 && ctx.measureText(`${result}${ellipsis}`).width > maxWidth) {
    result = result.slice(0, -1);
  }
  return `${result}${ellipsis}`;
}

function hasVisiblePixels(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): boolean {
  if (typeof ctx.getImageData !== "function") {
    return true;
  }
  const w = canvas.width;
  const h = canvas.height;
  if (w <= 0 || h <= 0) {
    return false;
  }
  try {
    const sampleSize = 16;
    const stepX = Math.max(1, Math.floor(w / sampleSize));
    const stepY = Math.max(1, Math.floor(h / sampleSize));
    for (let y = Math.floor(stepY / 2); y < h; y += stepY) {
      const row = ctx.getImageData(0, y, w, 1).data;
      for (let x = Math.floor(stepX / 2); x < w; x += stepX) {
        if ((row[x * 4 + 3] ?? 0) > 0) {
          return true;
        }
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Chrome 157+ native HTML-in-Canvas path (`content="drawable"` + `drawElementImage`).
 * Clones the grid without scroll clipping so the entire week is captured cleanly.
 */
async function exportScheduleWithHtmlInCanvas(
  sourceElement: HTMLElement,
  pixelRatio: number,
): Promise<Blob> {
  const clone = sourceElement.cloneNode(true) as HTMLElement;
  clone.setAttribute("drawable", "");

  // Hide live "En curso" badges from the exported snapshot.
  for (const currentEl of clone.querySelectorAll("[data-current-class='true'] span")) {
    if (currentEl.textContent?.trim().toLowerCase() === "en curso") {
      currentEl.remove();
    }
  }

  // Ensure full horizontal width without clipping on mobile viewports.
  const scrollWrapper = clone.querySelector(".overflow-x-auto") as HTMLElement | null;
  if (scrollWrapper) {
    scrollWrapper.style.overflow = "visible";
    scrollWrapper.style.width = "max-content";
  }
  clone.style.overflow = "hidden";
  clone.style.width = "max-content";
  clone.style.maxWidth = "none";

  // Measure clone cleanly inside the viewport (opacity ~0 so browser computes full layout).
  const measureHost = document.createElement("div");
  measureHost.style.position = "fixed";
  measureHost.style.left = "0";
  measureHost.style.top = "0";
  measureHost.style.opacity = "0";
  measureHost.style.pointerEvents = "none";
  measureHost.style.zIndex = "-1";
  measureHost.appendChild(clone);
  document.body.appendChild(measureHost);

  const rect = clone.getBoundingClientRect();
  const width = Math.max(1, Math.ceil(rect.width || clone.scrollWidth));
  const height = Math.max(1, Math.ceil(rect.height || clone.scrollHeight));
  measureHost.remove();

  const canvas = document.createElement("canvas") as DrawableCanvasElement;
  canvas.setAttribute("content", "drawable");
  canvas.width = Math.ceil(width * pixelRatio);
  canvas.height = Math.ceil(height * pixelRatio);
  canvas.style.position = "fixed";
  canvas.style.left = "0";
  canvas.style.top = "0";
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  canvas.style.opacity = "0.001";
  canvas.style.pointerEvents = "none";
  canvas.style.zIndex = "-1";
  canvas.appendChild(clone);
  document.body.appendChild(canvas);

  try {
    const ctx = canvas.getContext("2d") as HtmlInCanvasContext2D | null;
    if (!ctx || typeof ctx.drawElementImage !== "function") {
      throw new Error("drawElementImage is not available on this canvas context.");
    }

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let timeoutId: number | undefined;
      const paint = () => {
        if (settled) {
          return;
        }
        settled = true;
        if (timeoutId !== undefined) {
          window.clearTimeout(timeoutId);
        }
        try {
          ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
          ctx.clearRect(0, 0, width, height);
          ctx.drawElementImage!(clone, 0, 0, width, height);
          resolve();
        } catch (err) {
          reject(err instanceof Error ? err : new Error("HTML-in-Canvas paint failed."));
        }
      };

      canvas.onpaint = paint;
      timeoutId = window.setTimeout(paint, 180);
    });

    if (!hasVisiblePixels(canvas, ctx)) {
      throw new Error("HTML-in-Canvas produced a blank image.");
    }

    return await canvasToPngBlob(canvas);
  } finally {
    canvas.remove();
  }
}

function getLineDash(style: ScheduleGridLineStyle): number[] {
  return style === "dashed" ? [4, 4] : [];
}

/**
 * Universal Canvas 2D fallback renderer for Safari/iOS, Firefox, and older Chromium.
 */
export async function exportScheduleWithCanvas2D(
  input: Omit<ExportSchedulePngInput, "sourceElement">,
): Promise<Blob> {
  const { blocks, customBlocks, customization, getCourseColor, pixelRatio = 2 } = input;
  const allEntries = [
    ...blocks.map((block) => ({ kind: "course" as const, block })),
    ...customBlocks.map((block) => ({ kind: "custom" as const, block })),
  ];

  const hasSaturday = allEntries.some((e) => e.block.dayOfWeek === 6);
  const hasSunday = allEntries.some((e) => e.block.dayOfWeek === 7);
  const days: ScheduleDayOfWeek[] = [
    ...BASE_WEEKDAYS,
    ...(hasSaturday ? ([6] as ScheduleDayOfWeek[]) : []),
    ...(hasSunday ? ([7] as ScheduleDayOfWeek[]) : []),
  ];

  const minBlockHour =
    allEntries.length > 0
      ? Math.floor(Math.min(...allEntries.map((e) => e.block.startMinutes)) / 60)
      : 7;
  const maxBlockHour =
    allEntries.length > 0
      ? Math.ceil(
          Math.max(
            ...allEntries.map((e) =>
              resolveVisualEndMinutes(e.block.startMinutes, e.block.endMinutes),
            ),
          ) / 60,
        )
      : 19;

  const startHour = Math.min(7, minBlockHour);
  const endHour = Math.max(19, maxBlockHour);
  const hourCount = Math.max(1, endHour - startHour);
  const gridStartMinutes = startHour * 60;

  const width = TIME_COL_WIDTH_PX + days.length * DAY_COL_WIDTH_PX;
  const height = HEADER_HEIGHT_PX + hourCount * ROW_HEIGHT_PX;

  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * pixelRatio);
  canvas.height = Math.ceil(height * pixelRatio);

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("No se pudo crear el contexto de dibujo 2D.");
  }

  ctx.scale(pixelRatio, pixelRatio);
  const palette = getExportPalette(customization.canvasTheme);

  // Outer clip rounded frame
  ctx.save();
  drawRoundedRect(ctx, 0, 0, width, height, 16);
  ctx.clip();

  // Background fill
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  if (customization.canvasTheme === "dark_themed") {
    const g1 = ctx.createRadialGradient(
      width * 0.15,
      height * 0.1,
      0,
      width * 0.15,
      height * 0.1,
      width * 0.5,
    );
    g1.addColorStop(0, "rgba(99,102,241,0.28)");
    g1.addColorStop(1, "rgba(99,102,241,0)");
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, width, height);

    const g2 = ctx.createRadialGradient(
      width * 0.88,
      height * 0.85,
      0,
      width * 0.88,
      height * 0.85,
      width * 0.45,
    );
    g2.addColorStop(0, "rgba(236,72,153,0.22)");
    g2.addColorStop(1, "rgba(236,72,153,0)");
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, width, height);
  }

  // Decorations behind header, sticky hour column, and blocks.
  drawDecorations(ctx, customization.decorationPreset, width, height, palette.isDark);

  const lineDash = getLineDash(customization.gridLineStyle);
  const lineAlpha = customization.gridLineStyle === "subtle" ? 0.45 : 0.85;

  // Hour horizontal grid lines
  ctx.save();
  ctx.strokeStyle = palette.gridBorder;
  ctx.lineWidth = 1;
  ctx.globalAlpha = lineAlpha;
  ctx.setLineDash(lineDash);
  for (let i = 1; i < hourCount; i += 1) {
    const y = HEADER_HEIGHT_PX + i * ROW_HEIGHT_PX + 0.5;
    ctx.beginPath();
    ctx.moveTo(TIME_COL_WIDTH_PX, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  ctx.restore();

  // Day vertical grid lines
  ctx.save();
  ctx.strokeStyle = palette.gridBorder;
  ctx.lineWidth = 1;
  ctx.setLineDash(lineDash);
  for (let i = 1; i < days.length; i += 1) {
    const x = TIME_COL_WIDTH_PX + i * DAY_COL_WIDTH_PX + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, HEADER_HEIGHT_PX);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  ctx.restore();

  // Opaque header row (covers decorations)
  ctx.fillStyle = palette.headerBg;
  ctx.fillRect(0, 0, width, HEADER_HEIGHT_PX);

  // Opaque HORA sticky column (covers decorations)
  ctx.fillStyle = palette.stickyBg;
  ctx.fillRect(0, HEADER_HEIGHT_PX, TIME_COL_WIDTH_PX, height - HEADER_HEIGHT_PX);

  // Header & HORA borders
  ctx.save();
  ctx.strokeStyle = palette.gridBorder;
  ctx.lineWidth = 1;
  ctx.setLineDash(lineDash);
  ctx.beginPath();
  ctx.moveTo(0, HEADER_HEIGHT_PX + 0.5);
  ctx.lineTo(width, HEADER_HEIGHT_PX + 0.5);
  ctx.moveTo(TIME_COL_WIDTH_PX + 0.5, 0);
  ctx.lineTo(TIME_COL_WIDTH_PX + 0.5, height);
  ctx.stroke();
  for (let i = 1; i < hourCount; i += 1) {
    const y = HEADER_HEIGHT_PX + i * ROW_HEIGHT_PX + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(TIME_COL_WIDTH_PX, y);
    ctx.stroke();
  }
  for (let i = 1; i < days.length; i += 1) {
    const x = TIME_COL_WIDTH_PX + i * DAY_COL_WIDTH_PX + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, HEADER_HEIGHT_PX);
    ctx.stroke();
  }
  ctx.restore();

  // Header text
  ctx.fillStyle = palette.headerText;
  ctx.font = "700 11px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("HORA", TIME_COL_WIDTH_PX / 2, HEADER_HEIGHT_PX / 2);

  for (let i = 0; i < days.length; i += 1) {
    const day = days[i]!;
    const cx = TIME_COL_WIDTH_PX + i * DAY_COL_WIDTH_PX + DAY_COL_WIDTH_PX / 2;
    ctx.fillText(SCHEDULE_DAY_LABELS[day].toUpperCase(), cx, HEADER_HEIGHT_PX / 2);
  }

  // Hour labels
  ctx.fillStyle = palette.timeText;
  ctx.font = "500 10px system-ui, -apple-system, sans-serif";
  for (let i = 0; i < hourCount; i += 1) {
    const [line1, line2] = formatHourRangeLabel(startHour + i);
    const cy = HEADER_HEIGHT_PX + i * ROW_HEIGHT_PX + ROW_HEIGHT_PX / 2;
    ctx.fillText(line1, TIME_COL_WIDTH_PX / 2, cy - 6);
    ctx.fillText(line2, TIME_COL_WIDTH_PX / 2, cy + 7);
  }

  // Blocks (cover decorations)
  const blockRadius = customization.cornerStyle === "sharp" ? 0 : 6;
  const visibility = customization.fieldVisibility;

  for (const entry of allEntries) {
    const dayIdx = days.indexOf(entry.block.dayOfWeek);
    if (dayIdx === -1) {
      continue;
    }
    const visualEnd = resolveVisualEndMinutes(entry.block.startMinutes, entry.block.endMinutes);
    const x = TIME_COL_WIDTH_PX + dayIdx * DAY_COL_WIDTH_PX + 3;
    const y =
      HEADER_HEIGHT_PX + ((entry.block.startMinutes - gridStartMinutes) / 60) * ROW_HEIGHT_PX + 2;
    const w = DAY_COL_WIDTH_PX - 6;
    const h = Math.max(((visualEnd - entry.block.startMinutes) / 60) * ROW_HEIGHT_PX - 4, 38);
    const isCompactBlock = h < 56;

    const rawColor =
      entry.kind === "custom"
        ? (entry.block.color ?? DEFAULT_FREE_BLOCK_COLOR)
        : getCourseColor(entry.block.courseId) || DEFAULT_COURSE_COLOR;
    const colors = getBlockColors(
      rawColor,
      customization.blockStyle,
      customization.canvasTheme,
      palette,
    );

    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, blockRadius);
    ctx.fillStyle = colors.bg;
    ctx.fill();
    ctx.lineWidth = colors.borderWidth;
    ctx.strokeStyle = colors.border;
    ctx.setLineDash(colors.borderDash ?? []);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.clip();

    const textX = x + 7;
    const maxTextWidth = w - 14;
    let cursorY = y + 7;

    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = colors.title;
    ctx.font = "600 11.5px system-ui, -apple-system, sans-serif";
    const title = entry.kind === "custom" ? entry.block.title : entry.block.courseName;
    const titleLines = wrapTextLines(ctx, title, maxTextWidth, isCompactBlock ? 1 : 2);
    for (const line of titleLines) {
      ctx.fillText(truncateLine(ctx, line, maxTextWidth), textX, cursorY);
      cursorY += 13;
    }

    if (entry.kind === "custom") {
      if (visibility.showRoom && entry.block.room) {
        ctx.fillStyle = colors.meta;
        ctx.font = "500 10px system-ui, -apple-system, sans-serif";
        ctx.fillText(
          truncateLine(ctx, `( ${entry.block.room} )`, maxTextWidth),
          textX,
          cursorY + 1,
        );
        cursorY += 12;
      }
      if (!isCompactBlock && entry.block.secondaryText) {
        ctx.fillStyle = colors.sub;
        ctx.font = "400 9.5px system-ui, -apple-system, sans-serif";
        ctx.fillText(
          truncateLine(ctx, entry.block.secondaryText, maxTextWidth),
          textX,
          cursorY + 1,
        );
      }
    } else {
      if (visibility.showRoom) {
        const roomLabel = entry.block.room ?? "Por asignar";
        ctx.fillStyle = entry.block.room ? colors.meta : colors.sub;
        ctx.font = `${entry.block.room ? "500" : "italic 400"} 10px system-ui, -apple-system, sans-serif`;
        ctx.fillText(truncateLine(ctx, `( ${roomLabel} )`, maxTextWidth), textX, cursorY + 1);
        cursorY += 12;
      }
      if (!isCompactBlock) {
        if (visibility.showProfessor) {
          const profLabel = entry.block.professor ?? "Por asignar";
          ctx.fillStyle = colors.sub;
          ctx.font = `${entry.block.professor ? "400" : "italic 400"} 9.5px system-ui, -apple-system, sans-serif`;
          ctx.fillText(truncateLine(ctx, profLabel, maxTextWidth), textX, cursorY + 1);
          cursorY += 11;
        }
        if (visibility.showNrc) {
          ctx.fillStyle = colors.sub;
          ctx.font = "500 9.5px system-ui, -apple-system, sans-serif";
          ctx.fillText(truncateLine(ctx, entry.block.nrc, maxTextWidth), textX, cursorY + 1);
        }
      }
    }

    ctx.restore();
  }

  // Outer border
  drawRoundedRect(ctx, 0.5, 0.5, width - 1, height - 1, 16);
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.restore();
  return canvasToPngBlob(canvas);
}

/**
 * Exports the schedule as PNG using Chrome 157+ native HTML-in-Canvas when available,
 * and falls back seamlessly to the universal Canvas 2D renderer on Safari/Firefox/older browsers.
 */
export async function exportScheduleToPngBlob(
  input: ExportSchedulePngInput,
): Promise<SchedulePngExportResult> {
  const pixelRatio = input.pixelRatio ?? Math.max(2, window.devicePixelRatio || 2);

  if (supportsHtmlInCanvas() && input.sourceElement) {
    try {
      const blob = await exportScheduleWithHtmlInCanvas(input.sourceElement, pixelRatio);
      return { blob, method: "html-in-canvas" };
    } catch {
      // Fall back to universal Canvas 2D renderer if native HTML-in-Canvas fails.
    }
  }

  const blob = await exportScheduleWithCanvas2D({ ...input, pixelRatio });
  return { blob, method: "canvas-2d" };
}

/**
 * Uses the native Web Share API with files when supported (mobile/PWA);
 * otherwise triggers a PNG file download.
 */
export async function shareOrDownloadSchedulePng(
  blob: Blob,
  fileName = "horario.png",
): Promise<ShareScheduleResult> {
  const file = new File([blob], fileName, { type: "image/png" });
  const nav = typeof navigator !== "undefined" ? navigator : null;

  if (
    nav &&
    typeof nav.share === "function" &&
    typeof nav.canShare === "function" &&
    nav.canShare({ files: [file] })
  ) {
    try {
      await nav.share({
        title: "Mi horario",
        files: [file],
      });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return "cancelled";
      }
      // Fall through to download on unexpected share failure.
    }
  }

  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return "downloaded";
}
