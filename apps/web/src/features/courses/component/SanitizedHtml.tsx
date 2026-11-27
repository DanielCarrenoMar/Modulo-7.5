import { useEffect, useMemo, useRef } from "react";
import { sanitizeHtml } from "../../../lib/html/sanitize.ts";
import { getStoredImageBlobsByUrls } from "../../../lib/storage/db.ts";
import {
  createObjectUrlFromStoredImage,
  normalizeCanvasImageUrl,
  subscribeImageBlobCached,
} from "../../../lib/sync/imageCache.ts";

interface SanitizedHtmlProps {
  html: string | null | undefined;
  className?: string;
}

export function SanitizedHtml({ html, className = "" }: SanitizedHtmlProps) {
  const cleanHtml = useMemo(() => sanitizeHtml(html), [html]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!cleanHtml || !container || typeof URL.createObjectURL !== "function") {
      return;
    }

    const images = Array.from(container.querySelectorAll("img"));
    if (images.length === 0) {
      return;
    }

    const imageEntries: Array<{ img: HTMLImageElement; normalizedUrl: string }> = [];
    for (const img of images) {
      const originalSrc = img.getAttribute("data-original-src") ?? img.getAttribute("src");
      if (!originalSrc) {
        continue;
      }
      if (!img.hasAttribute("data-original-src")) {
        img.setAttribute("data-original-src", originalSrc);
      }
      const normalizedUrl = normalizeCanvasImageUrl(originalSrc);
      if (normalizedUrl) {
        imageEntries.push({ img, normalizedUrl });
      }
    }

    if (imageEntries.length === 0) {
      return;
    }

    let cancelled = false;
    const objectUrlsBySource: Record<string, string> = {};

    async function hydrateCachedImages(targetUrls: readonly string[]) {
      const blobsByUrl = await getStoredImageBlobsByUrls(targetUrls);
      if (cancelled) {
        return;
      }

      for (const { img, normalizedUrl } of imageEntries) {
        const stored = blobsByUrl[normalizedUrl];
        if (!stored) {
          continue;
        }
        let objectUrl = objectUrlsBySource[normalizedUrl];
        if (!objectUrl) {
          const created = createObjectUrlFromStoredImage(stored);
          if (!created) {
            continue;
          }
          objectUrl = created;
          objectUrlsBySource[normalizedUrl] = objectUrl;
        }
        img.setAttribute("src", objectUrl);
      }
    }

    const allUrls = imageEntries.map((entry) => entry.normalizedUrl);
    const trackedUrlSet: Record<string, true> = {};
    for (const url of allUrls) {
      trackedUrlSet[url] = true;
    }

    void hydrateCachedImages(allUrls);

    const unsubscribe = subscribeImageBlobCached((cachedUrl) => {
      if (trackedUrlSet[cachedUrl]) {
        void hydrateCachedImages([cachedUrl]);
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
      if (typeof URL.revokeObjectURL === "function") {
        for (const objectUrl of Object.values(objectUrlsBySource)) {
          URL.revokeObjectURL(objectUrl);
        }
      }
    };
  }, [cleanHtml]);

  return (
    <div
      ref={containerRef}
      className={`min-w-0 max-w-full overflow-x-hidden break-words space-y-2 text-sm leading-relaxed text-[var(--text-primary)] [&_a]:break-words [&_a]:text-[var(--brand-secondary)] [&_a]:underline [&_h1]:text-base [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:text-sm [&_h3]:font-semibold [&_img]:block [&_img]:h-auto [&_img]:max-w-none [&_img]:rounded-xl [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_span[data-media-scroll='true']]:block [&_span[data-media-scroll='true']]:w-full [&_span[data-media-scroll='true']]:max-w-full [&_span[data-media-scroll='true']]:overflow-x-auto [&_table]:w-full [&_table]:max-w-full [&_table]:table-fixed [&_td]:break-words [&_th]:break-words [&_ul]:list-disc [&_ul]:pl-5 ${className}`}
      dangerouslySetInnerHTML={{ __html: cleanHtml }}
    />
  );
}
