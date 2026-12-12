import {
  formatCustomEventUid,
  mergeCustomCalendarEvents,
  parseCustomEventIdFromUid,
  type CustomCalendarEvent,
} from "@modulo7/shared";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { setStoredPat } from "../../lib/auth/canvasSession.ts";
import { mswServer } from "../../test/msw.ts";
import type { CalendarRepository } from "./calendarRepository.ts";
import { localCalendarRepository } from "./localCalendarRepository.ts";
import { remoteCalendarRepository } from "./remoteCalendarRepository.ts";

function setupRemoteWorkerMock() {
  let customEvents: CustomCalendarEvent[] = [];
  let deletedEventUids: string[] = [];

  mswServer.use(
    http.get("*/calendar/events", () =>
      HttpResponse.json({
        ok: true,
        synced: true,
        customEvents,
        deletedEventUids,
        lastSeenActivityAt: null,
      }),
    ),
    http.put("*/calendar/events", async ({ request }) => {
      const body = (await request.json()) as {
        customEvents?: CustomCalendarEvent[];
        deletedEventUids?: string[];
      };
      if (Array.isArray(body.customEvents)) {
        customEvents = mergeCustomCalendarEvents(customEvents, body.customEvents);
      }
      if (Array.isArray(body.deletedEventUids)) {
        const merged = new Set(deletedEventUids);
        for (const uid of body.deletedEventUids) {
          if (parseCustomEventIdFromUid(uid) === null) {
            merged.add(uid);
          }
        }
        deletedEventUids = Array.from(merged);
      }
      return HttpResponse.json({
        ok: true,
        synced: true,
        customEvents,
        deletedEventUids,
      });
    }),
    http.delete("*/calendar/events/:uid", ({ params }) => {
      const uid = decodeURIComponent(String(params.uid));
      const customId = parseCustomEventIdFromUid(uid);
      if (customId !== null) {
        const nowIso = "2026-12-12T12:00:00.000Z";
        customEvents = customEvents.map((event) =>
          event.id === customId ? { ...event, updatedAt: nowIso, deletedAt: nowIso } : event,
        );
      } else if (!deletedEventUids.includes(uid)) {
        deletedEventUids = [...deletedEventUids, uid];
      }
      return HttpResponse.json({ ok: true });
    }),
  );
}

describe.each<{ name: string; repo: CalendarRepository }>([
  {
    name: "localCalendarRepository",
    repo: localCalendarRepository,
  },
  {
    name: "remoteCalendarRepository",
    repo: remoteCalendarRepository,
  },
])("$name contract", ({ repo }) => {
  beforeEach(() => {
    setStoredPat("test-token");
    setupRemoteWorkerMock();
  });

  it("starts empty and persists customEvents and deletedEventUids via saveChanges", async () => {
    const initial = await repo.getSnapshot();
    expect(initial.synced).toBe(true);
    expect(initial.customEvents).toEqual([]);
    expect(initial.deletedEventUids).toEqual([]);

    const event: CustomCalendarEvent = {
      id: "manual-1",
      courseId: 101,
      courseName: "Ingeniería de Software II",
      title: "Parcial 1",
      date: "2026-12-20T14:00:00.000Z",
      weightPercent: 25,
      updatedAt: "2026-12-12T10:00:00.000Z",
      deletedAt: null,
    };

    const saved = await repo.saveChanges({
      customEvents: [event],
      deletedEventUids: ["canvas-assignment-99"],
    });

    expect(saved.customEvents).toHaveLength(1);
    expect(saved.customEvents[0]?.title).toBe("Parcial 1");
    expect(saved.deletedEventUids).toEqual(["canvas-assignment-99"]);

    const reloaded = await repo.getSnapshot();
    expect(reloaded.customEvents).toHaveLength(1);
    expect(reloaded.deletedEventUids).toEqual(["canvas-assignment-99"]);
  });

  it("merges newer customEvent updates and handles deleteEvent for both custom and Canvas UIDs", async () => {
    await repo.saveChanges({
      customEvents: [
        {
          id: "manual-2",
          title: "Versión 1",
          date: "2026-12-21T10:00:00.000Z",
          weightPercent: 10,
          updatedAt: "2026-12-12T08:00:00.000Z",
          deletedAt: null,
        },
      ],
    });

    const updated = await repo.saveChanges({
      customEvents: [
        {
          id: "manual-2",
          title: "Versión 2",
          date: "2026-12-21T10:00:00.000Z",
          weightPercent: 15,
          updatedAt: "2026-12-12T09:00:00.000Z",
          deletedAt: null,
        },
      ],
    });
    expect(updated.customEvents.find((e) => e.id === "manual-2")?.title).toBe("Versión 2");

    await repo.deleteEvent(formatCustomEventUid("manual-2"));
    await repo.deleteEvent("canvas-assignment-500");

    const afterDelete = await repo.getSnapshot();
    const softDeleted = afterDelete.customEvents.find((e) => e.id === "manual-2");
    expect(softDeleted?.deletedAt).toBeTruthy();
    expect(afterDelete.deletedEventUids).toContain("canvas-assignment-500");
  });
});
