export interface CanvasApiError {
  readonly kind: "unauthorized" | "forbidden" | "not_found" | "http_error" | "network_error";
  readonly status: number;
  readonly message: string;
}

export function createCanvasApiError(status: number, message: string): CanvasApiError {
  if (status === 401) {
    return { kind: "unauthorized", status, message };
  }
  if (status === 403) {
    return { kind: "forbidden", status, message };
  }
  if (status === 404) {
    return { kind: "not_found", status, message };
  }
  if (status === 0) {
    return { kind: "network_error", status, message };
  }
  return { kind: "http_error", status, message };
}

export function isCanvasApiError(error: unknown): error is CanvasApiError {
  if (!error || typeof error !== "object") {
    return false;
  }
  return "kind" in error && "status" in error && "message" in error;
}
