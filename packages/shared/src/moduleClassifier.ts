import type { CanvasModuleItem } from "./types/canvas.ts";
import { MODULO7_ORIGIN, type ModuleItemAction } from "./types/domain.ts";

function isSafeHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  const parsed = URL.parse(trimmed);
  if (!parsed) {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }
  return trimmed;
}

export function sanitizeExternalUrl(
  rawUrl: string | null | undefined,
  fallbackUrl: string = MODULO7_ORIGIN,
): string {
  const safeFallback = isSafeHttpUrl(fallbackUrl) ?? MODULO7_ORIGIN;
  if (!rawUrl || !rawUrl.trim()) {
    return safeFallback;
  }
  return isSafeHttpUrl(rawUrl) ?? safeFallback;
}

export function classifyModuleItem(item: CanvasModuleItem, courseId?: number): ModuleItemAction {
  switch (item.type) {
    case "SubHeader":
      return { kind: "subheader" };

    case "Page":
      if (item.page_url) {
        return { kind: "in_app_page", pageUrl: item.page_url };
      }
      return {
        kind: "external_link",
        url: sanitizeExternalUrl(item.html_url, MODULO7_ORIGIN),
        label: "Abrir página en Módulo 7",
      };

    case "File":
      if (typeof item.content_id === "number") {
        return { kind: "in_app_file", fileId: item.content_id };
      }
      return {
        kind: "external_link",
        url: sanitizeExternalUrl(item.html_url, MODULO7_ORIGIN),
        label: "Abrir archivo en Módulo 7",
      };

    case "Assignment":
      if (typeof item.content_id === "number") {
        return { kind: "in_app_assignment", assignmentId: item.content_id };
      }
      return {
        kind: "external_link",
        url: sanitizeExternalUrl(item.html_url, MODULO7_ORIGIN),
        label: "Abrir tarea en Módulo 7",
      };

    case "Quiz": {
      const fallbackUrl =
        courseId !== undefined && typeof item.content_id === "number"
          ? `${MODULO7_ORIGIN}/courses/${courseId}/quizzes/${item.content_id}`
          : MODULO7_ORIGIN;
      return {
        kind: "external_quiz",
        url: sanitizeExternalUrl(item.html_url, fallbackUrl),
        label: "Abrir evaluación en Módulo 7",
      };
    }

    case "Discussion": {
      const fallbackUrl =
        courseId !== undefined && typeof item.content_id === "number"
          ? `${MODULO7_ORIGIN}/courses/${courseId}/discussion_topics/${item.content_id}`
          : MODULO7_ORIGIN;
      return {
        kind: "external_discussion",
        url: sanitizeExternalUrl(item.html_url, fallbackUrl),
        label: "Abrir foro en Módulo 7",
      };
    }

    case "ExternalUrl":
    case "ExternalTool":
      return {
        kind: "external_link",
        url: sanitizeExternalUrl(item.external_url ?? item.html_url, MODULO7_ORIGIN),
        label: "Abrir enlace externo",
      };
  }
}
