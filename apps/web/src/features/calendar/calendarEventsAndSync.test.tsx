import { type CustomCalendarEvent } from "@modulo7/shared";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { App } from "../../App.tsx";
import {
  getStoredCustomEvents,
  saveCustomEvents,
} from "../../lib/storage/db.ts";
import {
  authenticateWithPat,
  setNavigatorOnline,
  setupIcsDownloadCapture,
} from "../../test/helpers.ts";
import { mswServer } from "../../test/msw.ts";

async function openEventDetailAndGetAction(
  user: ReturnType<typeof userEvent.setup>,
  titleText: string,
  labelPattern: RegExp,
): Promise<HTMLElement> {
  await user.click(screen.getByText(titleText));
  await screen.findByRole("heading", { name: titleText });
  return screen.getByRole("button", { name: labelPattern });
}

function swipeLeftOnCard(uid: string, deltaX: number) {
  const card = screen.getByTestId(`swipeable-event-${uid}`);
  fireEvent.pointerDown(card, { button: 0, clientX: 240, clientY: 20, pointerType: "touch" });
  fireEvent.pointerMove(card, { clientX: 240 + deltaX, clientY: 20, pointerType: "touch" });
  fireEvent.pointerUp(card, { clientX: 240 + deltaX, clientY: 20, pointerType: "touch" });
}

describe("calendar events: temporary .ics with COLOR, AI evaluations with weightPercent, 1-week rule, and event deletion", () => {
  it("displays local AI evaluations with weightPercent, hides ones older than 1 week, and includes weightPercent in .ics", async () => {
    const user = userEvent.setup();
    const capture = setupIcsDownloadCapture();
    const dayMs = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const tenDaysAgoIso = (Reflect.construct(Date, [now - 10 * dayMs]) as Date).toISOString();
    const inFourDaysIso = (Reflect.construct(Date, [now + 4 * dayMs]) as Date).toISOString();

    const customEvents: CustomCalendarEvent[] = [
      {
        id: "ai-old-eval",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Evaluación IA vencida hace 10 días",
        date: tenDaysAgoIso,
        weightPercent: 15,
      },
      {
        id: "ai-project-eval",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Proyecto Final (Plan IA)",
        date: inFourDaysIso,
        weightPercent: 35,
        description: "Defensa presencial",
      },
    ];

    try {
      await saveCustomEvents(customEvents);
      await authenticateWithPat(user);
      await user.click(screen.getByRole("link", { name: /calendario/i }));

      expect(await screen.findByText("Proyecto Final (Plan IA)")).toBeInTheDocument();
      expect(screen.getByText(/35\s*%/)).toBeInTheDocument();
      expect(screen.queryByText("Evaluación IA vencida hace 10 días")).not.toBeInTheDocument();

      const addButton = await openEventDetailAndGetAction(
        user,
        "Proyecto Final (Plan IA)",
        /agregar al calendario/i,
      );
      await user.click(addButton);

      const exported = await capture.getDownloadedIcs();
      expect(exported.content).toContain("Proyecto Final (Plan IA)");
      expect(exported.content).toContain("35%");
      expect(exported.content).toMatch(/COLOR:[a-z]+/);
    } finally {
      capture.restore();
    }
  });

  it("pulls remote AI evaluations from D1 into Calendar UI and merges local AI evaluations bidirectionally", async () => {
    const user = userEvent.setup();
    const dayMs = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const remoteDueIso = (Reflect.construct(Date, [now + 2 * dayMs]) as Date).toISOString();
    const localDueIso = (Reflect.construct(Date, [now + 5 * dayMs]) as Date).toISOString();

    const remoteEval: CustomCalendarEvent = {
      id: "ai-d1-remote-1",
      courseId: 101,
      courseName: "Ingeniería de Software II",
      title: "Parcial I (Desde D1)",
      date: remoteDueIso,
      weightPercent: 25,
    };
    const localEval: CustomCalendarEvent = {
      id: "ai-local-only-2",
      courseId: 102,
      courseName: "Sistemas Distribuidos",
      title: "Quiz Local (IA)",
      date: localDueIso,
      weightPercent: 15,
    };

    const syncedPayloads: Array<Record<string, unknown>> = [];

    mswServer.use(
      http.get("*/calendar/events", () =>
        HttpResponse.json({
          ok: true,
          synced: true,
          deletedEventUids: [],
          customEvents: [remoteEval],
        }),
      ),
      http.put("*/calendar/events", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        syncedPayloads.push(body);
        return HttpResponse.json({
          ok: true,
          deletedEventUids: body.deletedEventUids ?? [],
          customEvents: body.customEvents ?? [remoteEval],
        });
      }),
    );

    await saveCustomEvents([localEval]);
    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));

    expect(await screen.findByText("Parcial I (Desde D1)")).toBeInTheDocument();
    expect(await screen.findByText("Quiz Local (IA)")).toBeInTheDocument();

    await waitFor(() => {
      expect(syncedPayloads.length).toBeGreaterThanOrEqual(1);
    });
    expect(syncedPayloads[0]?.customEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "ai-d1-remote-1" }),
        expect.objectContaining({ id: "ai-local-only-2" }),
      ]),
    );
  });

  it("removes deleted custom event from stored customEvents without adding its UID to deletedEventUids", async () => {
    const user = userEvent.setup();
    const dayMs = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const deletedRequestUids: string[] = [];

    const aiKeep: CustomCalendarEvent = {
      id: "ai-keep-local-1",
      courseId: 101,
      courseName: "Ingeniería de Software II",
      title: "Proyecto IA Conservado",
      date: (Reflect.construct(Date, [now + 4 * dayMs]) as Date).toISOString(),
      weightPercent: 30,
    };
    const aiRemove: CustomCalendarEvent = {
      id: "ai-remove-local-2",
      courseId: 101,
      courseName: "Ingeniería de Software II",
      title: "Quiz IA Eliminable",
      date: (Reflect.construct(Date, [now + 5 * dayMs]) as Date).toISOString(),
      weightPercent: 10,
    };

    mswServer.use(
      http.delete("*/calendar/events/:uid", ({ params }) => {
        deletedRequestUids.push(decodeURIComponent(String(params.uid)));
        return HttpResponse.json({ ok: true });
      }),
    );

    await saveCustomEvents([aiKeep, aiRemove]);
    const firstRender = await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));

    expect(await screen.findByText("Proyecto IA Conservado")).toBeInTheDocument();
    expect(await screen.findByText("Quiz IA Eliminable")).toBeInTheDocument();

    swipeLeftOnCard("custom-event-ai-remove-local-2@modulo7.ucab.edu.ve", -140);

    await waitFor(() => {
      expect(
        within(screen.getByRole("main")).queryByText("Quiz IA Eliminable"),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByText("Proyecto IA Conservado")).toBeInTheDocument();

    await waitFor(
      () => {
        expect(deletedRequestUids).toContain("custom-event-ai-remove-local-2@modulo7.ucab.edu.ve");
      },
      { timeout: 7000 },
    );

    // Verify deletion persists after remounting
    firstRender.unmount();
    render(<App />);
    await user.click(await screen.findByRole("link", { name: /calendario/i }));
    expect(await screen.findByText("Proyecto IA Conservado")).toBeInTheDocument();
    expect(screen.queryByText("Quiz IA Eliminable")).not.toBeInTheDocument();
  });

  it("replays offline custom event deletion on reconnect without resurrecting it or using deletedEventUids", async () => {
    const user = userEvent.setup();
    const dayMs = 24 * 60 * 60 * 1000;
    const now = Date.now();
    let deleteShouldFail = true;
    const remoteCustomEvents: CustomCalendarEvent[] = [
      {
        id: "ai-offline-delete-1",
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Entrega IA Offline",
        date: (Reflect.construct(Date, [now + 4 * dayMs]) as Date).toISOString(),
        weightPercent: 20,
      },
    ];
    const deletedRequestUids: string[] = [];

    mswServer.use(
      http.get("*/calendar/events", () =>
        HttpResponse.json({
          ok: true,
          synced: true,
          deletedEventUids: [],
          customEvents: [...remoteCustomEvents],
        }),
      ),
      http.delete("*/calendar/events/:uid", ({ params }) => {
        const uid = decodeURIComponent(String(params.uid));
        if (deleteShouldFail) {
          return HttpResponse.json({ error: "offline" }, { status: 503 });
        }
        deletedRequestUids.push(uid);
        const index = remoteCustomEvents.findIndex(
          (item) => `custom-event-${item.id}@modulo7.ucab.edu.ve` === uid,
        );
        if (index >= 0) {
          remoteCustomEvents.splice(index, 1);
        }
        return HttpResponse.json({ ok: true, uid });
      }),
    );

    const firstRender = await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));
    expect(await screen.findByText("Entrega IA Offline")).toBeInTheDocument();

    swipeLeftOnCard("custom-event-ai-offline-delete-1@modulo7.ucab.edu.ve", -140);

    await waitFor(() => {
      expect(
        within(screen.getByRole("main")).queryByText("Entrega IA Offline"),
      ).not.toBeInTheDocument();
    });

    // Reconnect and remount: pending custom event deletion should be replayed before GET merges remote state
    deleteShouldFail = false;
    firstRender.unmount();
    render(<App />);
    await user.click(await screen.findByRole("link", { name: /calendario/i }));

    await waitFor(() => {
      expect(deletedRequestUids).toContain("custom-event-ai-offline-delete-1@modulo7.ucab.edu.ve");
    });
    expect(screen.queryByText("Entrega IA Offline")).not.toBeInTheDocument();
  });

  it("resolves local vs remote custom event conflicts by updatedAt/deletedAt on sync", async () => {
    const user = userEvent.setup();
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const dueIso = (Reflect.construct(Date, [now + 3 * dayMs]) as Date).toISOString();

    const localNewer: CustomCalendarEvent = {
      id: "sync-lww-local-wins",
      courseId: 101,
      courseName: "Ingeniería de Software II",
      title: "Título Local Más Nuevo",
      date: dueIso,
      weightPercent: 20,
      updatedAt: "2026-12-10T15:00:00.000Z",
      deletedAt: null,
    };
    const remoteOlder: CustomCalendarEvent = {
      ...localNewer,
      title: "Título Remoto Viejo",
      updatedAt: "2026-12-10T10:00:00.000Z",
    };

    const localLegacy: CustomCalendarEvent = {
      id: "sync-lww-remote-wins",
      courseId: 101,
      courseName: "Ingeniería de Software II",
      title: "Título Local Legacy",
      date: dueIso,
      weightPercent: 10,
    };
    const remoteNewer: CustomCalendarEvent = {
      ...localLegacy,
      title: "Título Remoto Con Timestamp",
      updatedAt: "2026-12-10T11:00:00.000Z",
      deletedAt: null,
    };

    const localToDelete: CustomCalendarEvent = {
      id: "sync-lww-remote-deleted",
      courseId: 101,
      courseName: "Ingeniería de Software II",
      title: "Evento Borrado En Remoto",
      date: dueIso,
      weightPercent: 15,
      updatedAt: "2026-12-10T09:00:00.000Z",
      deletedAt: null,
    };
    const remoteTombstone: CustomCalendarEvent = {
      ...localToDelete,
      updatedAt: "2026-12-10T12:00:00.000Z",
      deletedAt: "2026-12-10T12:00:00.000Z",
    };

    const pushedPayloads: Array<{ customEvents?: CustomCalendarEvent[] }> = [];

    mswServer.use(
      http.get("*/calendar/events", () =>
        HttpResponse.json({
          ok: true,
          synced: true,
          deletedEventUids: [],
          customEvents: [remoteOlder, remoteNewer, remoteTombstone],
        }),
      ),
      http.put("*/calendar/events", async ({ request }) => {
        const body = (await request.json()) as { customEvents?: CustomCalendarEvent[] };
        pushedPayloads.push(body);
        return HttpResponse.json({
          ok: true,
          deletedEventUids: [],
          customEvents: body.customEvents ?? [],
        });
      }),
    );

    await saveCustomEvents([localNewer, localLegacy, localToDelete]);
    await authenticateWithPat(user);
    await user.click(screen.getByRole("link", { name: /calendario/i }));

    expect(await screen.findByText("Título Local Más Nuevo")).toBeInTheDocument();
    expect(await screen.findByText("Título Remoto Con Timestamp")).toBeInTheDocument();
    expect(screen.queryByText("Título Remoto Viejo")).not.toBeInTheDocument();
    expect(screen.queryByText("Título Local Legacy")).not.toBeInTheDocument();
    expect(screen.queryByText("Evento Borrado En Remoto")).not.toBeInTheDocument();

    await waitFor(() => {
      expect(pushedPayloads.length).toBeGreaterThanOrEqual(1);
    });
    const pushedWinner = pushedPayloads[0]?.customEvents?.find(
      (item) => item.id === "sync-lww-local-wins",
    );
    expect(pushedWinner?.title).toBe("Título Local Más Nuevo");

    const storedActive = await getStoredCustomEvents();
    expect(storedActive.map((item) => item.id).sort()).toEqual([
      "sync-lww-local-wins",
      "sync-lww-remote-wins",
    ]);
  });
});
