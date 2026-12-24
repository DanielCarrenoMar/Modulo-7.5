import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "../../../app/layout/AppShell.tsx";
import * as calendarSyncService from "../../../lib/sync/calendarSyncService.ts";
import { ThemeProvider } from "../../../lib/ui/theme/ThemeProvider.tsx";
import { toast } from "../../../lib/ui/toast/toastStore.ts";
import { PrivacySettingsPage } from "./PrivacySettingsPage.tsx";

function renderPrivacySettings() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      {
        element: <AppShell />,
        children: [{ path: "/settings/privacy", element: <PrivacySettingsPage /> }],
      },
    ],
    { initialEntries: ["/settings/privacy"] },
  );
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <RouterProvider router={router} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe("PrivacySettingsPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("opens confirmation modal and wipes all calendar event data on confirm", async () => {
    const user = userEvent.setup();
    const wipeSpy = vi
      .spyOn(calendarSyncService, "wipeAllCalendarEventsData")
      .mockResolvedValueOnce({ remoteDeleted: true });
    const toastInfoSpy = vi.spyOn(toast, "info");

    renderPrivacySettings();

    await user.click(
      screen.getByRole("button", { name: /borrar datos de eventos del calendario/i }),
    );
    expect(
      screen.getByRole("heading", { name: /¿borrar todos los datos de eventos del calendario\?/i }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /sí, borrar eventos/i }));

    await waitFor(() => {
      expect(wipeSpy).toHaveBeenCalledTimes(1);
    });
    expect(toastInfoSpy).toHaveBeenCalledWith(
      "Se eliminaron todos los datos de eventos del calendario.",
    );
  });

  it("shows an error toast when deleting calendar events remotely fails", async () => {
    const user = userEvent.setup();
    vi.spyOn(calendarSyncService, "wipeAllCalendarEventsData").mockRejectedValueOnce(
      new Error("network"),
    );
    const toastErrorSpy = vi.spyOn(toast, "error");

    renderPrivacySettings();

    await user.click(
      screen.getByRole("button", { name: /borrar datos de eventos del calendario/i }),
    );
    await user.click(screen.getByRole("button", { name: /sí, borrar eventos/i }));

    await waitFor(() => {
      expect(toastErrorSpy).toHaveBeenCalledTimes(1);
    });
  });
});
