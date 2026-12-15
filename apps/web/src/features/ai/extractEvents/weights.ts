import type { ExtractedEvaluation } from "@modulo7/shared";
import { findDateSignalMatches, parseDateSignalToKey } from "./candidates.ts";

export interface WeightSourceDocument {
  id: string;
  title: string;
  content: string;
}

const LOCAL_WINDOW_RADIUS_CHARS = 180;
const SAME_LINE_MAX_DISTANCE = 220;

const PERCENTAGE_PATTERN = /(?<!\d)(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:%|por\s+ciento\b)/gi;

const ATTENDANCE_KEYWORDS = /\b(?:asistencia|inasistencia|faltas)\b/i;
const TOTAL_KEYWORDS = /\b(?:total|acumulado|suma|definitiva|nota\s+final)\b/i;

const TITLE_STOP_WORDS = new Set([
  "de",
  "del",
  "la",
  "el",
  "los",
  "las",
  "y",
  "en",
  "a",
  "para",
  "por",
  "con",
  "un",
  "una",
  "sobre",
  "tema",
  "temas",
]);

const ROMAN_TO_ARABIC: Readonly<Record<string, string>> = {
  i: "1",
  ii: "2",
  iii: "3",
  iv: "4",
  v: "5",
  vi: "6",
};

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function tokenizeNormalized(value: string): string[] {
  return normalizeText(value)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0 && !TITLE_STOP_WORDS.has(token))
    .map((token) => ROMAN_TO_ARABIC[token] ?? token);
}

function parseEvaluationDateTarget(
  rawDate: string,
  fallbackYear: number,
): { dateKey: number; year: number } | null {
  const trimmed = rawDate.trim();
  const isoPrefixMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoPrefixMatch) {
    const year = Number(isoPrefixMatch[1]);
    const month = Number(isoPrefixMatch[2]);
    const day = Number(isoPrefixMatch[3]);
    return { dateKey: year * 10000 + month * 100 + day, year };
  }

  const signalKey = parseDateSignalToKey(trimmed, fallbackYear);
  if (signalKey !== null) {
    return { dateKey: signalKey, year: Math.floor(signalKey / 10000) };
  }

  const parsedMs = Date.parse(trimmed);
  if (Number.isNaN(parsedMs)) {
    return null;
  }
  const date = new Date(parsedMs);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  return { dateKey: year * 10000 + month * 100 + day, year };
}

function isIgnoredPercentageContext(
  text: string,
  matchStart: number,
  matchEnd: number,
  value: number,
): boolean {
  const context = normalizeText(
    text.slice(Math.max(0, matchStart - 40), Math.min(text.length, matchEnd + 40)),
  );
  if (ATTENDANCE_KEYWORDS.test(context)) {
    return true;
  }
  if (value === 100 && TOTAL_KEYWORDS.test(context)) {
    return true;
  }
  return false;
}

function isSameLine(
  text: string,
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  const betweenStart = Math.min(aEnd, bEnd);
  const betweenEnd = Math.max(aStart, bStart);
  if (betweenEnd - betweenStart > SAME_LINE_MAX_DISTANCE) {
    return false;
  }
  return !text.slice(betweenStart, betweenEnd).includes("\n");
}

function countTitleTokenMatches(titleTokens: readonly string[], snippet: string): number {
  if (titleTokens.length === 0) {
    return 0;
  }
  const snippetTokens = new Set(tokenizeNormalized(snippet));
  let matched = 0;
  for (const token of titleTokens) {
    if (snippetTokens.has(token)) {
      matched += 1;
    }
  }
  return matched;
}

/**
 * Option A: deterministic percentage extraction by proximity to the event date
 * anchored with normalized title tokens in the same line or local window.
 */
export function extractWeightPercentForEvaluation(
  documents: readonly WeightSourceDocument[],
  evaluation: Pick<ExtractedEvaluation, "title" | "date">,
  referenceDate: Date = new Date(),
): number | null {
  const target = parseEvaluationDateTarget(evaluation.date, referenceDate.getUTCFullYear());
  if (!target) {
    return null;
  }

  const titleTokens = Array.from(new Set(tokenizeNormalized(evaluation.title)));
  let bestScore = -1;
  let bestWeight: number | null = null;

  for (const doc of documents) {
    if (!doc.content) {
      continue;
    }

    const dateMatches = findDateSignalMatches(doc.content, target.year).filter(
      (match) => match.dateKey === target.dateKey,
    );

    for (const dateMatch of dateMatches) {
      const windowStart = Math.max(0, dateMatch.start - LOCAL_WINDOW_RADIUS_CHARS);
      const windowEnd = Math.min(doc.content.length, dateMatch.end + LOCAL_WINDOW_RADIUS_CHARS);
      const windowText = doc.content.slice(windowStart, windowEnd);

      PERCENTAGE_PATTERN.lastIndex = 0;
      for (const percentMatch of windowText.matchAll(PERCENTAGE_PATTERN)) {
        if (typeof percentMatch.index !== "number" || !percentMatch[1]) {
          continue;
        }

        const value = Number(percentMatch[1].replace(",", "."));
        if (!Number.isFinite(value) || value <= 0 || value > 100) {
          continue;
        }

        const absStart = windowStart + percentMatch.index;
        const absEnd = absStart + percentMatch[0].length;

        if (isIgnoredPercentageContext(doc.content, absStart, absEnd, value)) {
          continue;
        }

        const distance =
          absStart >= dateMatch.end
            ? absStart - dateMatch.end
            : dateMatch.start >= absEnd
              ? dateMatch.start - absEnd
              : 0;

        const sameLine = isSameLine(doc.content, dateMatch.start, dateMatch.end, absStart, absEnd);

        const snippetStart = Math.max(windowStart, Math.min(dateMatch.start, absStart) - 48);
        const snippetEnd = Math.min(windowEnd, Math.max(dateMatch.end, absEnd) + 48);
        const anchorSnippet = doc.content.slice(snippetStart, snippetEnd);
        const titleMatches = countTitleTokenMatches(titleTokens, anchorSnippet);

        let score = Math.max(0, 40 - Math.floor(distance / 5));
        if (sameLine) {
          score += 50;
        }
        score += Math.min(titleMatches, 4) * 25;
        if (absStart >= dateMatch.end) {
          score += 5;
        }

        if (score > bestScore) {
          bestScore = score;
          bestWeight = value;
        }
      }
    }
  }

  return bestWeight;
}
