import type { CanvasScoreStatistics } from "./types/canvas.ts";
import type { Base20ScoreStatistics } from "./types/domain.ts";

export function toBase20(
  score: number | null | undefined,
  pointsPossible: number | null | undefined,
): number | null {
  if (score == null || pointsPossible == null) {
    return null;
  }
  if (!Number.isFinite(score) || !Number.isFinite(pointsPossible)) {
    return null;
  }
  if (pointsPossible <= 0 || score < 0) {
    return null;
  }
  return (score * 20) / pointsPossible;
}

export function formatBase20(
  scoreBase20: number | null | undefined,
  fallback = "Sin calificación",
): string {
  if (scoreBase20 == null || !Number.isFinite(scoreBase20) || scoreBase20 < 0) {
    return fallback;
  }
  return `${scoreBase20.toFixed(2)} / 20`;
}

export function convertScoreStatisticsToBase20(
  stats: CanvasScoreStatistics | null | undefined,
  pointsPossible: number | null | undefined,
): Base20ScoreStatistics | null {
  if (!stats || pointsPossible == null || !Number.isFinite(pointsPossible) || pointsPossible <= 0) {
    return null;
  }

  const min = toBase20(stats.min, pointsPossible);
  const max = toBase20(stats.max, pointsPossible);
  const mean = toBase20(stats.mean, pointsPossible);

  if (min === null || max === null || mean === null) {
    return null;
  }

  const converted: Base20ScoreStatistics = {
    min,
    max,
    mean,
  };

  if (stats.lower_q !== undefined) {
    const lowerQ = toBase20(stats.lower_q, pointsPossible);
    if (lowerQ === null) {
      return null;
    }
    converted.lowerQ = lowerQ;
  }

  if (stats.median !== undefined) {
    const median = toBase20(stats.median, pointsPossible);
    if (median === null) {
      return null;
    }
    converted.median = median;
  }

  if (stats.upper_q !== undefined) {
    const upperQ = toBase20(stats.upper_q, pointsPossible);
    if (upperQ === null) {
      return null;
    }
    converted.upperQ = upperQ;
  }

  return converted;
}
