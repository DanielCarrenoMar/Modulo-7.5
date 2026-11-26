import { MODULO7_ORIGIN } from "@modulo7/shared";

export interface WorkerEnv {
  ALLOWED_ORIGINS?: string;
  CANVAS_ORIGIN?: string;
}

export interface WorkerHandlerDeps {
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export function resolveCanvasOrigin(env: WorkerEnv): string {
  const configured = env.CANVAS_ORIGIN?.trim();
  if (!configured) {
    return MODULO7_ORIGIN;
  }
  const parsed = URL.parse(configured);
  if (!parsed || (parsed.protocol !== "https:" && parsed.protocol !== "http:")) {
    return MODULO7_ORIGIN;
  }
  return parsed.origin;
}
