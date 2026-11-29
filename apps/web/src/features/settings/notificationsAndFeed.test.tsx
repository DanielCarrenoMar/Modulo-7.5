import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

function installMockPushSupport(): () => void {
  const originalNotification = window.Notification;
  const originalServiceWorkerDescriptor = Object.getOwnPropertyDescriptor(
    navigator,
    "serviceWorker",
  );

  const mockSubscription = {
    endpoint: "https://push.example.test/subscriptions/web-sub-1",
    toJSON: () => ({
      endpoint: "https://push.example.test/subscriptions/web-sub-1",
      keys: {
        p256dh: "BMockP256dhKey",
        auth: "MockAuthSecret",
      },
    }),
    unsubscribe: vi.fn<() => Promise<boolean>>(async () => true),
  };

  const mockPushManager = {
    getSubscription: vi.fn<() => Promise<typeof mockSubscription | null>>(async () => null),
    subscribe: vi.fn<() => Promise<typeof mockSubscription>>(async () => mockSubscription),
  };

  Object.defineProperty(window, "Notification", {
    configurable: true,
    value: {
      permission: "granted",
      requestPermission: vi.fn<() => Promise<NotificationPermission>>(async () => "granted"),
    },
  });

  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      ready: Promise.resolve({
        pushManager: mockPushManager,
      }),
    },
  });

  return () => {
    Object.defineProperty(window, "Notification", {
      configurable: true,
      value: originalNotification,
    });
    if (originalServiceWorkerDescriptor) {
      Object.defineProperty(navigator, "serviceWorker", originalServiceWorkerDescriptor);
    } else {
      Reflect.deleteProperty(navigator, "serviceWorker");
    }
  };
}

describe("Notifications & calendar feed settings: opt-in push notifications, delivery reminders, subscribable .ics feed, and D1 cleanup", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("enables delivery reminders by default while keeping grade push notifications and subscribable .ics feed disabled", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(screen.getByRole("link", { name: /notificaciones/i }));

    const gradeSwitch = await screen.findByRole("switch", {
      name: /calificaciones|notas|push/i,
    });
    const reminderSwitch = screen.getByRole("switch", {
      name: /recordatorios/i,
    });
    const feedSwitch = screen.getByRole("switch", {
      name: /feed|suscrib|calendario|\.ics/i,
    });

    expect(gradeSwitch).toHaveAttribute("aria-checked", "false");
    expect(reminderSwitch).toHaveAttribute("aria-checked", "true");
    expect(feedSwitch).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("checkbox", { name: /24\s*h/i })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /6\s*h/i })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /2\s*h/i })).toBeChecked();
    expect(screen.queryByText(/webcal:\/\//i)).not.toBeInTheDocument();
  });

  it("allows enabling push notifications, configuring 24h/6h/2h reminder windows, enabling webcal:// feed, and deleting D1 record when all are disabled", async () => {
    const user = userEvent.setup();
    const restorePush = installMockPushSupport();

    const subscribePayloads: Array<Record<string, unknown>> = [];
    const patchPayloads: Array<Record<string, unknown>> = [];
    let deleteCount = 0;

    mswServer.use(
      http.post("*/push/subscribe", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        subscribePayloads.push(body);
        return HttpResponse.json({
          ok: true,
          feedToken: "feed-token-ucab-9876543210",
          preferences: body.preferences,
        });
      }),
      http.patch("*/push/preferences", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        patchPayloads.push(body);
        return HttpResponse.json({
          ok: true,
          feedToken: body.calendarFeedEnabled ? "feed-token-ucab-9876543210" : null,
          preferences: body,
        });
      }),
      http.delete("*/push/subscribe", () => {
        deleteCount += 1;
        return HttpResponse.json({ ok: true });
      }),
      http.put("*/calendar/events", () => HttpResponse.json({ ok: true })),
    );

    try {
      await authenticateWithPat(user);
      await user.click(screen.getByRole("link", { name: /ajustes/i }));
      await user.click(screen.getByRole("link", { name: /notificaciones/i }));

      // 1. Enable grade push notifications
      const gradeSwitch = await screen.findByRole("switch", {
        name: /calificaciones|notas|push/i,
      });
      await user.click(gradeSwitch);
      await waitFor(() => {
        expect(subscribePayloads.length).toBeGreaterThanOrEqual(1);
      });

      // 2. Delivery reminders are enabled by default; adjust reminder windows (toggle 6h off, keep 24h and 2h)
      const reminderSwitch = screen.getByRole("switch", { name: /recordatorios/i });
      expect(reminderSwitch).toHaveAttribute("aria-checked", "true");

      const window24h = await screen.findByRole("checkbox", { name: /24\s*h/i });
      const window6h = screen.getByRole("checkbox", { name: /6\s*h/i });
      const window2h = screen.getByRole("checkbox", { name: /2\s*h/i });
      expect(window24h).toBeChecked();
      expect(window2h).toBeChecked();
      if (window6h instanceof HTMLInputElement && window6h.checked) {
        await user.click(window6h);
      }

      await waitFor(() => {
        expect(patchPayloads.length).toBeGreaterThanOrEqual(1);
      });

      // 3. Enable subscribable .ics feed and verify webcal:// link appears
      const feedSwitch = screen.getByRole("switch", {
        name: /feed|suscrib|calendario|\.ics/i,
      });
      await user.click(feedSwitch);

      expect(
        await screen.findByText(/webcal:\/\/.*feed-token-ucab-9876543210\.ics/i),
      ).toBeInTheDocument();

      // 4. Disable all toggles -> triggers server cleanup so D1 record + encrypted PAT are deleted
      await user.click(gradeSwitch);
      await user.click(reminderSwitch);
      await user.click(feedSwitch);

      await waitFor(() => {
        const lastPatch = patchPayloads.at(-1);
        const disabledAllViaPatch =
          lastPatch !== undefined &&
          lastPatch.gradeNotificationsEnabled === false &&
          lastPatch.remindersEnabled === false &&
          lastPatch.calendarFeedEnabled === false;
        expect(deleteCount > 0 || disabledAllViaPatch).toBe(true);
      });
      expect(screen.queryByText(/webcal:\/\//i)).not.toBeInTheDocument();
    } finally {
      restorePush();
    }
  });

  it("loads push preferences and feed token in the background when entering NotificationSettingsPage", async () => {
    const user = userEvent.setup();

    mswServer.use(
      http.get("*/push/preferences", () =>
        HttpResponse.json({
          ok: true,
          subscribed: true,
          feedToken: "synced-feed-token-1234",
          preferences: {
            gradeNotificationsEnabled: true,
            remindersEnabled: false,
            reminderWindowsHours: [6],
            calendarFeedEnabled: true,
          },
        }),
      ),
    );

    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(screen.getByRole("link", { name: /notificaciones/i }));

    await waitFor(() => {
      expect(
        screen.getByRole("switch", { name: /calificaciones|notas|push/i }),
      ).toHaveAttribute("aria-checked", "true");
      expect(screen.getByRole("switch", { name: /recordatorios/i })).toHaveAttribute(
        "aria-checked",
        "false",
      );
      expect(
        screen.getByRole("switch", { name: /feed|suscrib|calendario|\.ics/i }),
      ).toHaveAttribute("aria-checked", "true");
    });

    expect(
      await screen.findByText(/webcal:\/\/.*synced-feed-token-1234\.ics/i),
    ).toBeInTheDocument();
  });
});
