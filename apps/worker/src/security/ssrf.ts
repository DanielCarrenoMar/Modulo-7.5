import { ALLOWED_DOWNLOAD_HOST_PATTERNS } from "@modulo7/shared";

export type DownloadUrlValidationResult =
  | { ok: true; url: URL }
  | { ok: false; reason: "malformed" | "forbidden" };

export function validateDownloadUrl(rawUrl: string, baseUrl?: string): DownloadUrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, reason: "malformed" };
  }

  const parsed = baseUrl ? URL.parse(trimmed, baseUrl) : URL.parse(trimmed);
  if (!parsed) {
    return { ok: false, reason: "malformed" };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, reason: "forbidden" };
  }

  if (parsed.username || parsed.password || parsed.port) {
    return { ok: false, reason: "forbidden" };
  }

  const hostname = parsed.hostname.toLowerCase();
  const isAllowedHost = ALLOWED_DOWNLOAD_HOST_PATTERNS.some((pattern) => pattern.test(hostname));
  if (!isAllowedHost) {
    return { ok: false, reason: "forbidden" };
  }

  return { ok: true, url: parsed };
}

export function shouldForwardAuthorization(targetUrl: URL, canvasOrigin: string): boolean {
  return targetUrl.origin === canvasOrigin;
}
