import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { authenticateWithPat, setStandaloneDisplayMode } from "../../../test/helpers.ts";
import { mswServer } from "../../../test/msw.ts";

function installMockPushSupport(permission: NotificationPermission = "granted"): {
  restore: () => void;
  showNotification: ReturnType<typeof vi.fn>;
} {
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
  const showNotification = vi.fn<() => Promise<void>>(async () => undefined);

  Object.defineProperty(window, "Notification", {
    configurable: true,
    value: {
      permission,
      requestPermission: vi.fn<() => Promise<NotificationPermission>>(async () => permission),
    },
  });

  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      ready: Promise.resolve({
        pushManager: mockPushManager,
        showNotification,
      }),
    },
  });

  return {
    showNotification,
    restore: () => {
      Object.defineProperty(window, "Notification", {
        configurable: true,
        value: originalNotification,
      });
      if (originalServiceWorkerDescriptor) {
        Object.defineProperty(navigator, "serviceWorker", originalServiceWorkerDescriptor);
      } else {
        Reflect.deleteProperty(navigator, "serviceWorker");
      }
    },
  };
}

describe("Notifications & calendar feed settings: opt-in push notifications, delivery reminders, subscribable .ics feed, and D1 cleanup", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps all notifications and calendar feed disabled by default and redirects to server storage when trying to enable without server sync", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    await user.click(screen.getByRole("link", { name: /ajustes/i }));
    await user.click(screen.getByRole("link", { name: /notificaciones/i }));

    const gradeSwitch = await screen.findByRole("switch", {
      name: /calificaci[oó]n|calificaciones|notas|push/i,
    });
    const assignmentSwitch = screen.getByRole("switch", {
      name: /tareas/i,
    });
    const fileSwitch = screen.getByRole("switch", {
      name: /archivos/i,
    });
    const reminderSwitch = screen.getByRole("switch", {
      name: /recordatorio de eventos/i,
    });
    const feedSwitch = screen.getByRole("switch", {
      name: /feed|suscrib|calendario|\.ics/i,
    });

    expect(gradeSwitch).toHaveAttribute("aria-checked", "false");
    expect(assignmentSwitch).toHaveAttribute("aria-checked", "false");
    expect(fileSwitch).toHaveAttribute("aria-checked", "false");
    expect(reminderSwitch).toHaveAttribute("aria-checked", "false");
    expect(feedSwitch).toHaveAttribute("aria-checked", "false");

    const switchIds = screen.getAllByRole("switch").map((element) => element.getAttribute("id"));
    expect(switchIds.slice(0, 5)).toEqual([
      "push-reminders-switch",
      "push-grades-switch",
      "push-assignments-switch",
      "push-files-switch",
      "push-messages-switch",
    ]);
    expect(screen.queryByText(/webcal:\/\//i)).not.toBeInTheDocument();

    // Trying to enable any option without server sync explains why and redirects to /settings
    await user.click(gradeSwitch);
    expect(
      await screen.findByRole("heading", { name: /requiere almacenamiento remoto/i }),
    ).toBeInTheDocument();
    expect(gradeSwitch).toHaveAttribute("aria-checked", "false");

    await user.click(screen.getByRole("button", { name: /ir a ajustes/i }));
    expect(await screen.findByRole("heading", { level: 1, name: "Ajustes" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /almacenamiento remoto/i })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  it("requires consent to enable private server sync, allows enabling notifications and webcal:// feed, and deletes all D1 records when server sync is disabled", async () => {
    const user = userEvent.setup();
    const { restore: restorePush } = installMockPushSupport();

    const subscribePayloads: Array<Record<string, unknown>> = [];
    const patchPayloads: Array<Record<string, unknown>> = [];
    let deleteServerSyncCount = 0;
    let serverSyncActive = false;

    mswServer.use(
      http.get("*/push/preferences", () =>
        HttpResponse.json({
          ok: true,
          enabled: serverSyncActive,
          subscribed: false,
          feedToken: null,
          preferences: {
            gradeNotificationsEnabled: false,
            remindersEnabled: false,
            reminderWindowsHours: [168, 72, 24],
            calendarFeedEnabled: false,
          },
        }),
      ),
      http.get("*/server-sync", () =>
        HttpResponse.json({
          ok: true,
          enabled: serverSyncActive,
          updatedAt: serverSyncActive ? "2026-11-29T12:00:00Z" : null,
          subscribed: false,
          feedToken: null,
          preferences: {
            gradeNotificationsEnabled: false,
            remindersEnabled: false,
            reminderWindowsHours: [168, 72, 24],
            calendarFeedEnabled: false,
          },
          stats: {
            deletedEventUidsCount: 0,
            customEventsCount: 0,
            gradeStatesCount: 0,
            sentRemindersCount: 0,
          },
        }),
      ),
      http.post("*/push/subscribe", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        subscribePayloads.push(body);
        serverSyncActive = true;
        return HttpResponse.json({
          ok: true,
          enabled: true,
          feedToken: "feed-token-ucab-9876543210",
          preferences: body.preferences,
        });
      }),
      http.patch("*/push/preferences", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        patchPayloads.push(body);
        return HttpResponse.json({
          ok: true,
          enabled: true,
          feedToken: body.calendarFeedEnabled ? "feed-token-ucab-9876543210" : null,
          preferences: body,
        });
      }),
      http.delete("*/server-sync", () => {
        deleteServerSyncCount += 1;
        serverSyncActive = false;
        return HttpResponse.json({ ok: true, deleted: true });
      }),
      http.put("*/calendar/events", () => HttpResponse.json({ ok: true })),
    );

    try {
      await authenticateWithPat(user);
      await user.click(screen.getByRole("link", { name: /ajustes/i }));

      const expectedUpdatedAt = (
        Reflect.construct(Date, ["2026-11-29T12:00:00Z"]) as Date
      ).toLocaleString("es-VE", {
        dateStyle: "short",
        timeStyle: "short",
      });
      const serverSyncSwitch = await screen.findByRole("switch", {
        name: /almacenamiento remoto/i,
      });
      expect(serverSyncSwitch).toHaveAttribute("aria-checked", "false");
      expect(screen.queryByText(expectedUpdatedAt)).not.toBeInTheDocument();

      // 1. Activate private server sync -> shows consent modal listing shared data
      await user.click(serverSyncSwitch);
      expect(
        await screen.findByRole("heading", {
          name: /activar sincronización con servidor privado/i,
        }),
      ).toBeInTheDocument();
      expect(screen.getByText(/user_id/i)).toBeInTheDocument();
      expect(screen.getByText(/eventos del calendario eliminados/i)).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /aceptar y activar/i }));
      await waitFor(() => {
        expect(serverSyncSwitch).toHaveAttribute("aria-checked", "true");
      });
      expect(await screen.findByText(expectedUpdatedAt)).toBeInTheDocument();
      expect(screen.queryByText(/última actualización:/i)).not.toBeInTheDocument();

      // 2. Navigate to Notifications & calendar and enable notifications + windows + .ics feed
      await user.click(screen.getByRole("link", { name: /notificaciones/i }));

      const gradeSwitch = await screen.findByRole("switch", {
        name: /calificaci[oó]n|calificaciones|notas|push/i,
      });
      await user.click(gradeSwitch);
      await waitFor(() => {
        expect(subscribePayloads.length).toBeGreaterThanOrEqual(2);
      });

      const reminderSwitch = screen.getByRole("switch", { name: /recordatorio de eventos/i });
      await user.click(reminderSwitch);
      expect(reminderSwitch).toHaveAttribute("aria-checked", "true");

      const window7d = await screen.findByRole("checkbox", { name: /7\s*d[ií]as/i });
      const window3d = screen.getByRole("checkbox", { name: /3\s*d[ií]as/i });
      const window1d = screen.getByRole("checkbox", { name: /1\s*d[ií]a/i });
      expect(window7d).toBeChecked();
      expect(window1d).toBeChecked();
      if (window3d instanceof HTMLInputElement && window3d.checked) {
        await user.click(window3d);
      }

      await waitFor(() => {
        expect(patchPayloads.length).toBeGreaterThanOrEqual(1);
      });

      const feedSwitch = screen.getByRole("switch", {
        name: /feed|suscrib|calendario|\.ics/i,
      });
      await user.click(feedSwitch);

      const subscribeLink = await screen.findByRole("link", {
        name: /^suscribir$/i,
      });
      expect(subscribeLink).toHaveAttribute(
        "href",
        expect.stringMatching(/feed-token-ucab-9876543210\.ics/i),
      );

      // 3. Disable private server sync -> shows warning modal and deletes all user records from D1 on confirm
      await user.click(screen.getByRole("button", { name: /volver/i }));
      const syncSwitchAgain = await screen.findByRole("switch", {
        name: /almacenamiento remoto/i,
      });
      await user.click(syncSwitchAgain);

      expect(
        await screen.findByRole("heading", {
          name: /desactivar almacenamiento remoto/i,
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/se borrarán permanentemente todos los datos de tu usuario/i),
      ).toBeInTheDocument();
      expect(deleteServerSyncCount).toBe(0);
      expect(syncSwitchAgain).toHaveAttribute("aria-checked", "true");

      // Canceling keeps server sync active
      await user.click(screen.getByRole("button", { name: /cancelar/i }));
      expect(deleteServerSyncCount).toBe(0);
      expect(syncSwitchAgain).toHaveAttribute("aria-checked", "true");

      // Confirming deletes all user records from D1
      await user.click(syncSwitchAgain);
      await user.click(await screen.findByRole("button", { name: /desactivar y borrar datos/i }));

      await waitFor(() => {
        expect(deleteServerSyncCount).toBe(1);
        expect(syncSwitchAgain).toHaveAttribute("aria-checked", "false");
      });
      expect(screen.queryByText(/última actualización:/i)).not.toBeInTheDocument();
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
          enabled: true,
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
        screen.getByRole("switch", { name: /calificaci[oó]n|calificaciones|notas|push/i }),
      ).toHaveAttribute("aria-checked", "true");
      expect(screen.getByRole("switch", { name: /recordatorio de eventos/i })).toHaveAttribute(
        "aria-checked",
        "false",
      );
      expect(
        screen.getByRole("switch", { name: /feed|suscrib|calendario|\.ics/i }),
      ).toHaveAttribute("aria-checked", "true");
    });

    const subscribeLink = await screen.findByRole("link", { name: /^suscribir$/i });
    expect(subscribeLink).toHaveAttribute(
      "href",
      expect.stringMatching(/synced-feed-token-1234\.ics/i),
    );
  });

  it("shows a test notification via ServiceWorkerRegistration.showNotification and surfaces denied permission errors", async () => {
    const user = userEvent.setup();
    const grantedMock = installMockPushSupport("granted");

    try {
      await authenticateWithPat(user);
      await user.click(screen.getByRole("link", { name: /ajustes/i }));
      await user.click(screen.getByRole("link", { name: /notificaciones/i }));

      const testButton = await screen.findByRole("button", { name: /probar notificación/i });
      await user.click(testButton);

      await waitFor(() => {
        expect(grantedMock.showNotification).toHaveBeenCalledWith(
          "Módulo 7.5",
          expect.objectContaining({
            body: expect.stringMatching(/notificaciones están activas/i),
            icon: "/icon-192.png",
          }),
        );
      });
    } finally {
      grantedMock.restore();
    }

    const deniedMock = installMockPushSupport("denied");
    try {
      const testButton = await screen.findByRole("button", { name: /probar notificación/i });
      await user.click(testButton);

      expect(await screen.findByRole("alert")).toHaveTextContent(
        /permiso de notificaciones está bloqueado/i,
      );
      expect(deniedMock.showNotification).not.toHaveBeenCalled();
    } finally {
      deniedMock.restore();
    }
  });

  it("shows iOS install tutorial when Notification API is unsupported in non-standalone iOS Safari", async () => {
    const user = userEvent.setup();
    const originalNotificationDescriptor = Object.getOwnPropertyDescriptor(window, "Notification");
    const originalUserAgentDescriptor = Object.getOwnPropertyDescriptor(navigator, "userAgent");

    setStandaloneDisplayMode(false);
    Object.defineProperty(window, "Notification", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15",
    });

    try {
      await authenticateWithPat(user);
      await user.click(screen.getByRole("link", { name: /ajustes/i }));
      await user.click(screen.getByRole("link", { name: /notificaciones/i }));

      expect(
        await screen.findByText(/cómo activar notificaciones en iphone \/ ipad/i),
      ).toBeInTheDocument();
      expect(screen.getByText(/agregar a pantalla de inicio/i)).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /probar notificación/i }),
      ).not.toBeInTheDocument();
    } finally {
      if (originalNotificationDescriptor) {
        Object.defineProperty(window, "Notification", originalNotificationDescriptor);
      } else {
        Reflect.deleteProperty(window, "Notification");
      }
      if (originalUserAgentDescriptor) {
        Object.defineProperty(navigator, "userAgent", originalUserAgentDescriptor);
      }
    }
  });

  it("shows Android unblock tutorial when permission is denied, and supports requesting permission from default state", async () => {
    const user = userEvent.setup();
    const originalUserAgentDescriptor = Object.getOwnPropertyDescriptor(navigator, "userAgent");
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/122.0.0.0 Mobile",
    });

    const deniedMock = installMockPushSupport("denied");
    try {
      await authenticateWithPat(user);
      await user.click(screen.getByRole("link", { name: /ajustes/i }));
      await user.click(screen.getByRole("link", { name: /notificaciones/i }));

      expect(await screen.findByText(/cómo desbloquear las notificaciones/i)).toBeInTheDocument();
      expect(screen.getByText(/ajustes de android/i)).toBeInTheDocument();
    } finally {
      deniedMock.restore();
      if (originalUserAgentDescriptor) {
        Object.defineProperty(navigator, "userAgent", originalUserAgentDescriptor);
      }
    }

    const defaultMock = installMockPushSupport("default");
    const notificationObj = window.Notification as unknown as {
      permission: NotificationPermission;
      requestPermission: ReturnType<typeof vi.fn>;
    };
    notificationObj.requestPermission.mockImplementation(async () => {
      notificationObj.permission = "granted";
      return "granted";
    });

    try {
      await user.click(screen.getByRole("button", { name: /volver/i }));
      await user.click(screen.getByRole("link", { name: /notificaciones/i }));

      const activateButton = await screen.findByRole("button", { name: /activar permisos/i });
      await user.click(activateButton);

      await waitFor(() => {
        expect(notificationObj.requestPermission).toHaveBeenCalledTimes(1);
        expect(
          screen.getByText(/notificaciones permitidas en este navegador/i),
        ).toBeInTheDocument();
      });

      const troubleshootToggle = screen.getByRole("button", {
        name: /no te llegan las notificaciones/i,
      });
      await user.click(troubleshootToggle);
      expect(await screen.findByText(/revisa los ajustes del sistema/i)).toBeInTheDocument();
    } finally {
      defaultMock.restore();
    }
  });
});
