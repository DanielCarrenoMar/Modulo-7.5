import { ALLOWED_DOWNLOAD_HOST_PATTERNS, MODULO7_ORIGIN } from "@modulo7/shared";
import { useEffect, useState } from "react";
import { getStoredImageBlob, onDatabaseReset, type StoredImageBlob } from "../storage/db.ts";

export function createObjectUrlFromStoredImage(record: StoredImageBlob): string | null {
  if (typeof URL.createObjectURL !== "function") {
    return null;
  }
  try {
    if (record.blob instanceof Blob) {
      return URL.createObjectURL(record.blob);
    }
    if (record.bytes instanceof ArrayBuffer || ArrayBuffer.isView(record.bytes)) {
      const reconstructed = Reflect.construct(Blob, [
        [record.bytes],
        { type: record.mimeType || "image/png" },
      ]) as Blob;
      return URL.createObjectURL(reconstructed);
    }
    if (record.blob && typeof record.blob === "object") {
      return URL.createObjectURL(record.blob);
    }
  } catch {
    return null;
  }
  return null;
}

type ImageCachedListener = (url: string) => void;

let imageCachedListeners: ImageCachedListener[] = [];

onDatabaseReset(() => {
  imageCachedListeners = [];
});

export function notifyImageBlobCached(url: string): void {
  for (const listener of imageCachedListeners) {
    listener(url);
  }
}

export function subscribeImageBlobCached(listener: ImageCachedListener): () => void {
  imageCachedListeners = [...imageCachedListeners, listener];
  return () => {
    imageCachedListeners = imageCachedListeners.filter((item) => item !== listener);
  };
}

export function normalizeCanvasImageUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (
    !trimmed ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("javascript:") ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("?")
  ) {
    return null;
  }

  const parsed = trimmed.startsWith("/") ? URL.parse(trimmed, MODULO7_ORIGIN) : URL.parse(trimmed);
  if (!parsed || parsed.protocol !== "https:") {
    return null;
  }

  return parsed.toString();
}

export function isAutoDownloadableImageUrl(rawUrl: string | null | undefined): string | null {
  const normalized = normalizeCanvasImageUrl(rawUrl);
  if (!normalized) {
    return null;
  }
  const parsed = URL.parse(normalized);
  if (!parsed || parsed.username || parsed.password || parsed.port) {
    return null;
  }
  const hostname = parsed.hostname.toLowerCase();
  const isAllowed = ALLOWED_DOWNLOAD_HOST_PATTERNS.some((pattern) => pattern.test(hostname));
  return isAllowed ? normalized : null;
}

export function extractImageUrlsFromHtml(html: string | null | undefined): string[] {
  if (!html || typeof document === "undefined") {
    return [];
  }
  const template = document.createElement("template");
  template.innerHTML = html;
  const seen: Record<string, true> = {};
  const urls: string[] = [];

  for (const img of Array.from(template.content.querySelectorAll("img[src]"))) {
    const normalized = isAutoDownloadableImageUrl(img.getAttribute("src"));
    if (normalized && !seen[normalized]) {
      seen[normalized] = true;
      urls.push(normalized);
    }
  }

  return urls;
}

export function useCachedImageUrl(rawUrl: string | null | undefined): string | null {
  const normalizedUrl = normalizeCanvasImageUrl(rawUrl);
  const [cachedEntry, setCachedEntry] = useState<{
    sourceUrl: string;
    objectUrl: string;
  } | null>(null);

  useEffect(() => {
    if (!normalizedUrl || typeof URL.createObjectURL !== "function") {
      return;
    }

    let cancelled = false;
    let activeObjectUrl: string | null = null;

    async function loadCachedBlob() {
      if (!normalizedUrl) {
        return;
      }
      const stored = await getStoredImageBlob(normalizedUrl);
      if (cancelled) {
        return;
      }
      if (!stored) {
        setCachedEntry((prev) => (prev?.sourceUrl === normalizedUrl ? null : prev));
        return;
      }
      const nextUrl = createObjectUrlFromStoredImage(stored);
      if (!nextUrl) {
        setCachedEntry((prev) => (prev?.sourceUrl === normalizedUrl ? null : prev));
        return;
      }
      if (activeObjectUrl && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(activeObjectUrl);
      }
      activeObjectUrl = nextUrl;
      setCachedEntry({ sourceUrl: normalizedUrl, objectUrl: nextUrl });
    }

    void loadCachedBlob();

    const unsubscribe = subscribeImageBlobCached((cachedUrl) => {
      if (cachedUrl === normalizedUrl) {
        void loadCachedBlob();
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
      if (activeObjectUrl && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(activeObjectUrl);
      }
    };
  }, [normalizedUrl]);

  const objectUrl =
    cachedEntry && cachedEntry.sourceUrl === normalizedUrl ? cachedEntry.objectUrl : null;

  return objectUrl ?? normalizedUrl ?? rawUrl ?? null;
}
