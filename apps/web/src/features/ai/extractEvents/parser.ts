import type { ExtractedEvaluation, StructuredExtractionResult } from "@modulo7/shared";

function stripMarkdownCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = /^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i.exec(trimmed);
  if (fenceMatch && typeof fenceMatch[1] === "string") {
    return fenceMatch[1].trim();
  }
  return trimmed;
}

function isValidEvaluationDate(rawDate: unknown): rawDate is string {
  if (typeof rawDate !== "string") {
    return false;
  }
  const trimmed = rawDate.trim();
  if (trimmed.length === 0 || /^\d+$/.test(trimmed)) {
    return false;
  }
  return !Number.isNaN(Date.parse(trimmed));
}

function isValidWeightPercent(rawWeight: unknown): rawWeight is number | null | undefined {
  if (rawWeight === null || rawWeight === undefined) {
    return true;
  }
  return (
    typeof rawWeight === "number" &&
    Number.isFinite(rawWeight) &&
    rawWeight >= 0 &&
    rawWeight <= 100
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildCourseNameVariants(courseName: string): string[] {
  const trimmed = courseName.trim();
  if (!trimmed) {
    return [];
  }
  const variants = new Set<string>([trimmed]);
  const withoutParens = trimmed
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (withoutParens.length >= 3) {
    variants.add(withoutParens);
  }
  const beforeDash = withoutParens.split(/\s+[-–—|]\s+/)[0]?.trim() ?? "";
  if (beforeDash.length >= 3) {
    variants.add(beforeDash);
  }
  return Array.from(variants).sort((a, b) => b.length - a.length);
}

/**
 * Strips accidental course-name mentions from the start, end, or parentheses of an event title.
 */
export function sanitizeEvaluationTitle(title: string, courseName?: string): string {
  const original = title.trim();
  if (!original || !courseName?.trim()) {
    return original;
  }

  let cleaned = original;
  const variants = buildCourseNameVariants(courseName);

  for (const variant of variants) {
    const escaped = escapeRegExp(variant);
    const patterns = [
      new RegExp(`^${escaped}\\s*[:\\-–—|·/]\\s*`, "i"),
      new RegExp(`\\s*[:\\-–—|·/]\\s*${escaped}$`, "i"),
      new RegExp(`\\s*\\(\\s*${escaped}\\s*\\)\\s*$`, "i"),
      new RegExp(`\\s+(?:de|del|en)\\s+${escaped}$`, "i"),
    ];

    for (const pattern of patterns) {
      const candidate = cleaned.replace(pattern, "").trim();
      if (candidate.length > 0 && candidate !== cleaned) {
        cleaned = candidate;
      }
    }
  }

  return cleaned.length > 0 ? cleaned : original;
}

export function parseExtractedEvaluations(rawOutput: string): StructuredExtractionResult {
  const cleaned = stripMarkdownCodeFence(rawOutput);
  if (cleaned.length === 0) {
    return { ok: false, error: "La respuesta de la IA está vacía." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return {
      ok: false,
      error: "La respuesta de la IA no contiene un JSON válido de evaluaciones.",
    };
  }

  if (!Array.isArray(parsed)) {
    return {
      ok: false,
      error: "La respuesta de la IA debe ser un arreglo JSON de evaluaciones.",
    };
  }

  const evaluations: ExtractedEvaluation[] = [];

  for (let index = 0; index < parsed.length; index += 1) {
    const item = parsed[index] as Record<string, unknown> | null;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return {
        ok: false,
        error: `La evaluación #${index + 1} no tiene un formato de objeto válido.`,
      };
    }

    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (title.length === 0) {
      return {
        ok: false,
        error: `La evaluación #${index + 1} debe incluir un título no vacío.`,
      };
    }

    if (!isValidEvaluationDate(item.date)) {
      return {
        ok: false,
        error: `La evaluación "${title}" tiene una fecha inválida.`,
      };
    }

    if (!isValidWeightPercent(item.weightPercent)) {
      return {
        ok: false,
        error: `La evaluación "${title}" tiene un porcentaje inválido (debe estar entre 0 y 100 o ser null).`,
      };
    }

    const notes =
      typeof item.notes === "string" && item.notes.trim().length > 0
        ? item.notes.trim()
        : undefined;

    evaluations.push({
      title,
      date: item.date.trim(),
      weightPercent: item.weightPercent ?? null,
      ...(notes ? { notes } : {}),
    });
  }

  return { ok: true, evaluations };
}
