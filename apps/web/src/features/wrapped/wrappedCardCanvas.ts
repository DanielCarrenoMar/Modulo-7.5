import { formatBase20 } from "@modulo7/shared";
import type { WrappedSummary } from "./wrappedMetrics.ts";

const CARD_WIDTH = 1080;
const CARD_HEIGHT = 1920;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) {
    return text;
  }
  const ellipsis = "…";
  let result = text;
  while (result.length > 1 && ctx.measureText(`${result}${ellipsis}`).width > maxWidth) {
    result = result.slice(0, -1);
  }
  return `${result.trimEnd()}${ellipsis}`;
}

export function renderWrappedSummaryToCanvas(
  canvas: HTMLCanvasElement,
  summary: WrappedSummary,
): void {
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }

  const accent = summary.archetype.accentFrom;

  // Minimal deep obsidian canvas
  ctx.fillStyle = "#09090D";
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Subtle single-accent radial spotlight
  const topSpotlight = ctx.createRadialGradient(860, 220, 30, 860, 220, 620);
  topSpotlight.addColorStop(0, `${accent}42`);
  topSpotlight.addColorStop(1, "rgba(9, 9, 13, 0)");
  ctx.fillStyle = topSpotlight;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  const bottomSpotlight = ctx.createRadialGradient(180, 1660, 20, 180, 1660, 520);
  bottomSpotlight.addColorStop(0, `${accent}2B`);
  bottomSpotlight.addColorStop(1, "rgba(9, 9, 13, 0)");
  ctx.fillStyle = bottomSpotlight;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  const fontStack = '"Istok Web", system-ui, -apple-system, sans-serif';
  const paddingX = 88;
  const contentWidth = CARD_WIDTH - paddingX * 2;

  // Minimal top header
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(paddingX + 10, 118, 10, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#E4E4E7";
  ctx.font = `700 26px ${fontStack}`;
  ctx.fillText("MÓDULO 7.5 · WRAPPED", paddingX + 34, 128);

  ctx.fillStyle = "#71717A";
  ctx.font = `600 26px ${fontStack}`;
  ctx.textAlign = "right";
  ctx.fillText(summary.periodLabel.toUpperCase(), CARD_WIDTH - paddingX, 128);
  ctx.textAlign = "left";

  // Hairline divider
  ctx.fillStyle = "rgba(255, 255, 255, 0.1)";
  ctx.fillRect(paddingX, 168, contentWidth, 2);

  // Editorial title
  ctx.fillStyle = "#A1A1AA";
  ctx.font = `600 32px ${fontStack}`;
  ctx.fillText("RESUMEN DEL ÚLTIMO AÑO", paddingX, 246);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 76px ${fontStack}`;
  ctx.fillText(
    truncateText(ctx, `El año de ${summary.studentShortName}`, contentWidth),
    paddingX,
    338,
  );

  // Minimalist archetype card (1px hairline border)
  const heroY = 398;
  const heroHeight = 232;
  drawRoundedRect(ctx, paddingX, heroY, contentWidth, heroHeight, 32);
  ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Accent left stripe
  drawRoundedRect(ctx, paddingX + 32, heroY + 42, 10, heroHeight - 84, 5);
  ctx.fillStyle = accent;
  ctx.fill();

  ctx.fillStyle = accent;
  ctx.font = `700 22px ${fontStack}`;
  ctx.fillText("ARQUETIPO ACADÉMICO", paddingX + 66, heroY + 68);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 56px ${fontStack}`;
  ctx.fillText(
    truncateText(ctx, summary.archetype.title, contentWidth - 110),
    paddingX + 66,
    heroY + 140,
  );

  ctx.fillStyle = "#A1A1AA";
  ctx.font = `400 28px ${fontStack}`;
  ctx.fillText(
    truncateText(ctx, summary.archetype.tagline, contentWidth - 110),
    paddingX + 66,
    heroY + 192,
  );

  // 2x2 Minimal KPI Grid
  const kpis: ReadonlyArray<{ label: string; value: string; sub: string }> = [
    {
      label: "MATERIAS",
      value: String(summary.coursesCount),
      sub: summary.terms.length > 0 ? summary.terms.slice(-2).join(" · ") : "Últimos 12 meses",
    },
    {
      label: "ENTREGAS",
      value: String(summary.totalSubmissions),
      sub:
        summary.onTimeRate !== null
          ? `${summary.onTimeRate}% a tiempo`
          : `${summary.totalAssignmentsInYear} evaluaciones`,
    },
    {
      label: "PROMEDIO / 20",
      value: summary.averageBase20 !== null ? summary.averageBase20.toFixed(2) : "—",
      sub:
        summary.averageBase20 !== null
          ? `${summary.gradedCount} evaluaciones`
          : "Sin notas registradas",
    },
    {
      label: "MES PICO",
      value: summary.peakMonth ? summary.peakMonth.shortLabel.toUpperCase() : "—",
      sub: summary.peakMonth
        ? `${summary.peakMonth.submissions} ${
            summary.peakMonth.submissions === 1 ? "entrega" : "entregas"
          }`
        : "Sin picos registrados",
    },
  ];

  const gridTop = 678;
  const gap = 28;
  const tileWidth = (contentWidth - gap) / 2;
  const tileHeight = 224;

  kpis.forEach((kpi, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const x = paddingX + col * (tileWidth + gap);
    const y = gridTop + row * (tileHeight + gap);

    drawRoundedRect(ctx, x, y, tileWidth, tileHeight, 28);
    ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#71717A";
    ctx.font = `700 22px ${fontStack}`;
    ctx.fillText(kpi.label, x + 36, y + 54);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = `700 72px ${fontStack}`;
    ctx.fillText(truncateText(ctx, kpi.value, tileWidth - 72), x + 36, y + 142);

    ctx.fillStyle = "#A1A1AA";
    ctx.font = `400 24px ${fontStack}`;
    ctx.fillText(truncateText(ctx, kpi.sub, tileWidth - 72), x + 36, y + 190);
  });

  // Top 3 Courses card
  const coursesTop = 1184;
  const topThree = summary.topCourses.slice(0, 3);
  const coursesCardHeight = 426;
  drawRoundedRect(ctx, paddingX, coursesTop, contentWidth, coursesCardHeight, 32);
  ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "#71717A";
  ctx.font = `700 22px ${fontStack}`;
  ctx.fillText("TOP MATERIAS DEL AÑO", paddingX + 40, coursesTop + 58);

  if (topThree.length === 0) {
    ctx.fillStyle = "#A1A1AA";
    ctx.font = `400 28px ${fontStack}`;
    ctx.fillText("Sin materias activas en los últimos 12 meses.", paddingX + 40, coursesTop + 138);
  } else {
    topThree.forEach((course, index) => {
      const rowY = coursesTop + 104 + index * 104;

      ctx.fillStyle = "#52525B";
      ctx.font = `700 28px ${fontStack}`;
      ctx.fillText(`0${index + 1}`, paddingX + 40, rowY + 32);

      ctx.fillStyle = course.color;
      ctx.beginPath();
      ctx.arc(paddingX + 104, rowY + 22, 9, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#FFFFFF";
      ctx.font = `700 30px ${fontStack}`;
      ctx.fillText(truncateText(ctx, course.name, contentWidth - 180), paddingX + 132, rowY + 32);

      const metaParts = [
        `${course.submissionsCount} ${course.submissionsCount === 1 ? "entrega" : "entregas"}`,
      ];
      if (course.averageBase20 !== null) {
        metaParts.push(`Prom. ${formatBase20(course.averageBase20)}`);
      }
      ctx.fillStyle = "#A1A1AA";
      ctx.font = `400 22px ${fontStack}`;
      ctx.fillText(metaParts.join(" · "), paddingX + 132, rowY + 68);
    });
  }

  // Highlight footer bar
  const stripY = 1650;
  drawRoundedRect(ctx, paddingX, stripY, contentWidth, 122, 24);
  ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
  ctx.lineWidth = 2;
  ctx.stroke();

  const highlightTitle = summary.bestEvaluation ? "MEJOR EVALUACIÓN" : "HORARIO FAVORITO";
  const highlightBody = summary.bestEvaluation
    ? `${summary.bestEvaluation.assignmentName} · ${formatBase20(summary.bestEvaluation.scoreBase20)}`
    : summary.dominantTimeOfDay
      ? `${summary.dominantTimeOfDay.label} (${summary.dominantTimeOfDay.rangeLabel})`
      : `${summary.announcementsCount} anuncios · ${summary.conversationsCount} chats`;

  ctx.fillStyle = accent;
  ctx.font = `700 20px ${fontStack}`;
  ctx.fillText(highlightTitle, paddingX + 36, stripY + 46);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 28px ${fontStack}`;
  ctx.fillText(truncateText(ctx, highlightBody, contentWidth - 72), paddingX + 36, stripY + 90);

  // Minimal bottom caption
  ctx.fillStyle = "#71717A";
  ctx.font = `600 24px ${fontStack}`;
  ctx.fillText("Canvas LMS · Últimos 12 meses", paddingX, 1848);

  ctx.textAlign = "right";
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 26px ${fontStack}`;
  ctx.fillText("Módulo 7.5", CARD_WIDTH - paddingX, 1848);
  ctx.textAlign = "left";
}

export async function createWrappedCardPngBlob(summary: WrappedSummary): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  renderWrappedSummaryToCanvas(canvas, summary);
  return new Promise<Blob | null>((resolve) => {
    if (typeof canvas.toBlob !== "function") {
      resolve(null);
      return;
    }
    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}

export function buildWrappedShareText(summary: WrappedSummary): string {
  const lines = [
    `Mi Módulo 7.5 Wrapped (${summary.periodLabel})`,
    `Arquetipo: ${summary.archetype.title}`,
    `Materias: ${summary.coursesCount} · Entregas: ${summary.totalSubmissions}`,
  ];
  if (summary.averageBase20 !== null) {
    lines.push(`Promedio: ${formatBase20(summary.averageBase20)}`);
  }
  if (summary.topCourses[0]) {
    lines.push(`Materia #1: ${summary.topCourses[0].name}`);
  }
  return lines.join("\n");
}

export async function downloadWrappedCardPng(summary: WrappedSummary): Promise<boolean> {
  const blob = await createWrappedCardPngBlob(summary);
  if (!blob) {
    return false;
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `modulo7-wrapped-${summary.yearLabel.replace(/[^0-9-]/g, "") || "anual"}.png`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
  return true;
}
