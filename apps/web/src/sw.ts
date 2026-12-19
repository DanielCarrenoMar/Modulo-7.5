/// <reference lib="webworker" />

import { CacheableResponsePlugin } from "workbox-cacheable-response";
import { clientsClaim } from "workbox-core";
import { ExpirationPlugin } from "workbox-expiration";
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
  type PrecacheEntry,
} from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { CacheFirst } from "workbox-strategies";

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<PrecacheEntry | string>;
};

interface PushPayload {
  title?: unknown;
  body?: unknown;
  url?: unknown;
  tag?: unknown;
  data?: unknown;
}

void self.skipWaiting();
clientsClaim();

// oxlint-disable-next-line no-underscore-dangle
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

registerRoute(
  new NavigationRoute(createHandlerBoundToURL("/index.html"), {
    denylist: [/^\/assets\//],
  }),
);

registerRoute(
  /\/assets\/(?:DocumentFileViewer-|pdf\.worker)[^?#]*\.(?:js|mjs|css)(?:\?.*)?$/,
  new CacheFirst({
    cacheName: "document-viewer-assets-v2",
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 30,
      }),
      new CacheableResponsePlugin({
        statuses: [200],
      }),
      {
        cacheWillUpdate: async ({ response }) => {
          if (!response || response.status !== 200) {
            return null;
          }
          const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
          if (
            contentType.includes("javascript") ||
            contentType.includes("ecmascript") ||
            contentType.includes("text/css")
          ) {
            return response;
          }
          return null;
        },
      },
    ],
  }),
  "GET",
);

function resolveSafeNotificationUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    return "/";
  }
  try {
    const parsed = new URL(rawUrl.trim(), self.location.origin);
    if (parsed.origin !== self.location.origin) {
      return "/";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

self.addEventListener("push", (event) => {
  const raw = event.data ? event.data.text() : "";
  let payload: PushPayload = {};
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      payload = parsed && typeof parsed === "object" ? (parsed as PushPayload) : { body: raw };
    } catch {
      payload = { body: raw };
    }
  }

  const title = typeof payload.title === "string" && payload.title ? payload.title : "Módulo 7.5";
  const body =
    typeof payload.body === "string" && payload.body
      ? payload.body
      : "Tienes una nueva actualización.";
  const targetUrl = resolveSafeNotificationUrl(payload.url);
  const extraData =
    payload.data && typeof payload.data === "object"
      ? (payload.data as Record<string, unknown>)
      : {};

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: typeof payload.tag === "string" ? payload.tag : undefined,
      data: {
        ...extraData,
        url: targetUrl,
      },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const notificationData = event.notification.data as { url?: unknown } | null | undefined;
  const targetUrl = resolveSafeNotificationUrl(notificationData?.url);

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          if ("navigate" in client) {
            void client.navigate(targetUrl);
          }
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    }),
  );
});
