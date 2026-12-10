self.addEventListener("push", (event) => {
  const raw = event.data ? event.data.text() : "";
  let payload = {};
  if (raw) {
    try {
      payload = JSON.parse(raw);
    } catch {
      payload = { body: raw };
    }
  }

  const title = typeof payload.title === "string" && payload.title ? payload.title : "Módulo 7.5";
  const body =
    typeof payload.body === "string" && payload.body
      ? payload.body
      : "Tienes una nueva actualización.";
  const targetUrl = typeof payload.url === "string" && payload.url ? payload.url : "/";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: typeof payload.tag === "string" ? payload.tag : undefined,
      data: {
        ...(payload.data && typeof payload.data === "object" ? payload.data : {}),
        url: targetUrl,
      },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl =
    event.notification.data && typeof event.notification.data.url === "string"
      ? event.notification.data.url
      : "/";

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
