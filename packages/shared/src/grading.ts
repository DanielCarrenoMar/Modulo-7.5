import type { Base20ScoreStatistics } from "./types/domain.ts";
import type { CanvasScoreStatistics } from "./types/canvas.ts";

export function toBase20(
  _score: number | null | undefined,
  _pointsPossible: number | null | undefined,
): number | null {
  throw Error("Not implemented");
}

export function formatBase20(
  _scoreBase20: number | null | undefined,
  _fallback = "Sin calificación",
): string {
  throw Error("Not implemented");
}

export function convertScoreStatisticsToBase20(
  _stats: CanvasScoreStatistics | null | undefined,
  _pointsPossible: number | null | undefined,
): Base20ScoreStatistics | null {
  throw Error("Not implemented");
}
