import { describe, expect, it } from "vitest";
import { createWorkerHandler } from "../index.ts";
import { createInMemoryWorkerStore } from "../test/mockStore.ts";

const USER_TOKEN = "valid-user-token";

function createCanvasFetchMock(): typeof fetch {
  return async (input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/api/v1/users/self")) {
      return new Response(JSON.stringify({ id: 42, name: "Estudiante Prueba" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response("Not Found", { status: 404 });
  };
}

const SAMPLE_SCHEDULE = {
  meta: {
    fileName: "Horario completo 202715.pdf",
    importedAt: "2026-12-22T20:00:00.000Z",
    totalBlocks: 1,
    uniqueNrcs: 1,
    pageCount: 4,
  },
  blocks: [
    {
      id: "16570-1-480-590",
      nrc: "16570",
      courseName: "Inteligencia Artificial",
      professor: "Lárez Mata, Jesús",
      dayOfWeek: 1 as const,
      startTime: "08:00",
      endTime: "09:50",
      startMinutes: 480,
      endMinutes: 590,
      room: "LBDAT",
    },
  ],
  updatedAt: "2026-12-22T20:00:00.000Z",
  deletedAt: null,
};

describe("schedule worker routes", () => {
  it("returns synced: false when user has not enabled remote sync", async () => {
    const store = createInMemoryWorkerStore();
    const handler = createWorkerHandler({ store, fetchImpl: createCanvasFetchMock() });

    const res = await handler.fetch(
      new Request("https://worker.test/schedule", {
        headers: { Authorization: `Bearer ${USER_TOKEN}` },
      }),
      {},
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ synced: false, schedule: null });

    const putRes = await handler.fetch(
      new Request("https://worker.test/schedule", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${USER_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(SAMPLE_SCHEDULE),
      }),
      {},
    );
    expect(putRes.status).toBe(403);
  });

  it("supports upsert with last-write-wins, tombstone delete, and full cleanup on deleteUser", async () => {
    const store = createInMemoryWorkerStore();
    await store.upsertUser({
      userId: "42",
      subscription: null,
      preferences: {
        gradeNotificationsEnabled: false,
        remindersEnabled: false,
        reminderWindowsHours: [24],
        calendarFeedEnabled: false,
      },
      feedToken: null,
      courseColors: {},
      customEvents: [],
      deletedEventUids: [],
      lastSeenAt: null,
      lastSeenActivityAt: null,
      updatedAt: "2026-12-22T19:00:00.000Z",
    });

    const handler = createWorkerHandler({ store, fetchImpl: createCanvasFetchMock() });

    const putRes = await handler.fetch(
      new Request("https://worker.test/schedule", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${USER_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(SAMPLE_SCHEDULE),
      }),
      {},
    );
    expect(putRes.status).toBe(200);
    const putBody = (await putRes.json()) as { synced: boolean; applied: boolean };
    expect(putBody.synced).toBe(true);
    expect(putBody.applied).toBe(true);

    // Older write should be rejected by last-write-wins
    const staleRes = await handler.fetch(
      new Request("https://worker.test/schedule", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${USER_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ...SAMPLE_SCHEDULE,
          updatedAt: "2026-12-22T18:00:00.000Z",
        }),
      }),
      {},
    );
    const staleBody = (await staleRes.json()) as { applied: boolean };
    expect(staleBody.applied).toBe(false);

    // Delete writes tombstone
    const delRes = await handler.fetch(
      new Request(
        "https://worker.test/schedule?deletedAt=2026-12-22T21:00:00.000Z",
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${USER_TOKEN}` },
        },
      ),
      {},
    );
    expect(delRes.status).toBe(200);
    const delBody = (await delRes.json()) as {
      schedule: { deletedAt: string | null; blocks: unknown[] };
    };
    expect(delBody.schedule.deletedAt).toBe("2026-12-22T21:00:00.000Z");
    expect(delBody.schedule.blocks).toEqual([]);

    // Disabling remote sync wipes schedule record completely
    await store.deleteUser("42");
    expect(await store.getUserSchedule("42")).toBeNull();
  });
});
