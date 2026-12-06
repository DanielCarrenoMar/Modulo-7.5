import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { setStoredServerSyncEnabled } from "../../lib/storage/preferences.ts";
import { authenticateWithPat } from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

describe("S5: Activity bell relocated to header right of Search with unread indicator using last_seen_activity_at", () => {
  it("removes Novedades from BottomNav and places it in header immediately to the right of Buscar", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    const nav = screen.getByRole("navigation", { name: /navegación principal/i });
    expect(within(nav).queryByRole("link", { name: /novedades/i })).not.toBeInTheDocument();

    const header = screen.getByRole("banner");
    const searchLink = within(header).getByRole("link", { name: /buscar/i });
    const activityLink = within(header).getByRole("link", { name: /novedades/i });

    expect(activityLink).toHaveAttribute("href", "/activity");
    // Activity icon must appear immediately after Search in DOM order (to its right)
    expect(
      searchLink.compareDocumentPosition(activityLink) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("shows a circular indicator in var(--brand-primary) for unread activity, clears it on visit, and syncs last_seen_activity_at only when serverSyncEnabled is true", async () => {
    const user = userEvent.setup();
    const remoteActivitySyncPayloads: Array<Record<string, unknown>> = [];

    // Seed an older last_seen_activity_at so fixture announcements/grades are unread
    localStorage.setItem("modulo7:last-seen-activity-at", "2026-01-01T00:00:00.000Z");

    mswServer.use(
      http.put("*/activity/last-seen", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        remoteActivitySyncPayloads.push(body);
        return HttpResponse.json({
          ok: true,
          lastSeenActivityAt: body.lastSeenActivityAt,
        });
      }),
    );

    // First test with serverSyncEnabled = false (opt-in off)
    setStoredServerSyncEnabled(false);
    await authenticateWithPat(user);

    const header = screen.getByRole("banner");
    const activityLink = within(header).getByRole("link", { name: /novedades/i });

    // Unread indicator circle using var(--brand-primary) must be visible
    await waitFor(() => {
      const indicator = activityLink.querySelector(
        '[data-testid="activity-unread-indicator"], span[class*="brand-primary"]',
      );
      expect(indicator).not.toBeNull();
    });

    await user.click(activityLink);
    expect(
      await screen.findByRole("heading", { level: 1, name: /novedades/i }),
    ).toBeInTheDocument();

    // Visiting Novedades updates local last_seen_activity_at and clears the indicator
    await waitFor(() => {
      const updatedTimestamp = localStorage.getItem("modulo7:last-seen-activity-at");
      expect(updatedTimestamp).not.toBeNull();
      expect(updatedTimestamp).not.toBe("2026-01-01T00:00:00.000Z");
    });

    await waitFor(() => {
      const indicator = activityLink.querySelector(
        '[data-testid="activity-unread-indicator"], span[class*="brand-primary"]',
      );
      expect(indicator).toBeNull();
    });

    // Strict opt-in: no remote sync when serverSyncEnabled is false
    expect(remoteActivitySyncPayloads).toHaveLength(0);
  });

  it("syncs last_seen_activity_at to the worker when serverSyncEnabled is true", async () => {
    const user = userEvent.setup();
    const remoteActivitySyncPayloads: Array<Record<string, unknown>> = [];

    localStorage.setItem("modulo7:last-seen-activity-at", "2026-01-01T00:00:00.000Z");
    setStoredServerSyncEnabled(true);

    mswServer.use(
      http.get("*/server-sync", () =>
        HttpResponse.json({
          ok: true,
          enabled: true,
          updatedAt: "2026-12-01T12:00:00.000Z",
          lastSeenAt: "2026-12-01T12:00:00.000Z",
          lastSeenActivityAt: "2026-01-01T00:00:00.000Z",
          subscribed: false,
          feedToken: null,
          preferences: {
            gradeNotificationsEnabled: false,
            remindersEnabled: false,
            reminderWindowsHours: [24, 6, 2],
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
      http.put("*/activity/last-seen", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        remoteActivitySyncPayloads.push(body);
        return HttpResponse.json({
          ok: true,
          lastSeenActivityAt: body.lastSeenActivityAt,
        });
      }),
    );

    await authenticateWithPat(user);

    const header = screen.getByRole("banner");
    const activityLink = within(header).getByRole("link", { name: /novedades/i });
    await user.click(activityLink);

    await waitFor(() => {
      expect(remoteActivitySyncPayloads.length).toBeGreaterThanOrEqual(1);
    });
    expect(typeof remoteActivitySyncPayloads[0]?.lastSeenActivityAt).toBe("string");
  });

  it("navigates back to the previous page when clicking the Novedades icon while already on /activity", async () => {
    const user = userEvent.setup();
    await authenticateWithPat(user);

    // Go to Calendario first, then open Novedades from header
    await user.click(screen.getByRole("link", { name: /calendario/i }));
    expect(
      await screen.findByRole("heading", { level: 1, name: /calendario de entregas/i }),
    ).toBeInTheDocument();

    const header = screen.getByRole("banner");
    const activityLink = within(header).getByRole("link", { name: /novedades/i });
    await user.click(activityLink);
    expect(
      await screen.findByRole("heading", { level: 1, name: /novedades/i }),
    ).toBeInTheDocument();

    // Clicking Novedades again returns to the previous page (Calendario)
    await user.click(activityLink);
    expect(
      await screen.findByRole("heading", { level: 1, name: /calendario de entregas/i }),
    ).toBeInTheDocument();
  });

  it("shows unread indicator when there is a newer app update and clears it after visiting Novedades", async () => {
    const user = userEvent.setup();
    localStorage.setItem("modulo7:last-seen-activity-at", "2026-12-01T00:00:00.000Z");

    mswServer.use(
      http.get("*/canvas/api/v1/courses/101/assignments", () => HttpResponse.json([])),
      http.get("*/canvas/api/v1/courses/102/assignments", () => HttpResponse.json([])),
      http.get("*/app-updates", () =>
        HttpResponse.json({
          updates: [
            {
              id: 1,
              title: "Nueva versión",
              contentMarkdown: "Correcciones generales",
              publishedAt: "2026-12-06T12:00:00.000Z",
              createdAt: "2026-12-06T12:00:00.000Z",
            },
          ],
        }),
      ),
    );

    await authenticateWithPat(user);
    const header = screen.getByRole("banner");
    const activityLink = within(header).getByRole("link", { name: /novedades/i });

    await waitFor(() => {
      expect(
        activityLink.querySelector('[data-testid="activity-unread-indicator"]'),
      ).not.toBeNull();
    });

    await user.click(activityLink);
    expect(await screen.findByText("Nueva versión")).toBeInTheDocument();

    await waitFor(() => {
      expect(activityLink.querySelector('[data-testid="activity-unread-indicator"]')).toBeNull();
    });
  });
});
