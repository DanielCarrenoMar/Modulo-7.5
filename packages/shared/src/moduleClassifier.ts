import type { CanvasModuleItem } from "./types/canvas.ts";
import type { ModuleItemAction } from "./types/domain.ts";

export function sanitizeExternalUrl(
  _rawUrl: string | null | undefined,
  _fallbackUrl?: string,
): string {
  throw Error("Not implemented");
}

export function classifyModuleItem(_item: CanvasModuleItem, _courseId?: number): ModuleItemAction {
  throw Error("Not implemented");
}
