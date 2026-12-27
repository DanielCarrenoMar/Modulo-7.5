import { formatCustomEventUid, type CustomCalendarEvent } from "@modulo7/shared";
import { describe, expect, it, vi } from "vitest";
import {
  registerGraderCalendarSyncSubscriber,
  type GraderEvaluationsSyncSummary,
  type SyncEvaluationsToGraderOptions,
} from "../external/grader/graderSyncService.ts";
import { createCustomCalendarEvent, editCustomCalendarEvent } from "./calendarEventEditor.ts";
import {
  createCalendarEventsBus,
  type CalendarEventsChangeEvent,
} from "./calendarEventsBus.ts";
import type { CalendarRepository, CalendarSnapshot } from "./calendarRepository.ts";
import {
  registerRemoteCalendarSyncSubscriber,
  syncCalendarEventsWithWorker,
} from "./calendarSync.ts";
import { deleteCalendarEvent } from "./calendarSyncService.ts";
import {
  getPendingDeletedCustomEventIds,
  getPendingUpdatedCustomEventIds,
} from "./db.ts";

function createFakeRepository(overrides: Partial<CalendarRepository> = {}): CalendarRepository {
  let customEvents: CustomCalendarEvent[] = [];
  let deletedEventUids: string[] = [];

  const getSnapshot = vi.fn<() => Promise<CalendarSnapshot>>(async () => ({
    synced: true,
    customEvents,
    deletedEventUids,
  }));

  const saveChanges = vi.fn<CalendarRepository["saveChanges"]>(async (changes) => {
    if (changes.customEvents) {
      const byId = new Map(customEvents.map((event) => [event.id, event]));
      for (const event of changes.customEvents) {
        byId.set(event.id, event);
      }
      customEvents = Array.from(byId.values());
    }
    if (changes.deletedEventUids) {
      deletedEventUids = Array.from(new Set([...deletedEventUids, ...changes.deletedEventUids]));
    }
    return { synced: true, customEvents, deletedEventUids };
  });

  const deleteEvent = vi.fn<CalendarRepository["deleteEvent"]>(async (uid) => {
    const customPrefix = "custom-event-";
    const customSuffix = "@modulo7.ucab.edu.ve";
    if (uid.startsWith(customPrefix) && uid.endsWith(customSuffix)) {
      const id = uid.slice(customPrefix.length, -customSuffix.length);
      const nowIso = (Reflect.construct(Date, []) as Date).toISOString();
      customEvents = customEvents.map((event) =>
        event.id === id ? { ...event, updatedAt: nowIso, deletedAt: nowIso } : event,
      );
      return;
    }
    deletedEventUids = deletedEventUids.includes(uid)
      ? deletedEventUids
      : [...deletedEventUids, uid];
  });

  return {
    source: "remote",
    getSnapshot,
    saveChanges,
    deleteEvent,
    ...overrides,
  };
}

function createEmptyGraderSummary(): GraderEvaluationsSyncSummary {
  return {
    integrationsSynced: [],
    variantsSynced: [],
    coursesCreatedCount: 0,
    createdCount: 0,
    skippedExistingCount: 0,
    ignoredWithoutWeightCount: 0,
    skippedOverWeightLimit: [],
    errors: [],
  };
}

const sampleEvent: CustomCalendarEvent = {
  id: "ev-bus-1",
  courseId: 101,
  courseName: "Ingeniería de Software II",
  title: "Parcial 1",
  date: "2027-01-20T10:00:00-04:00",
  weightPercent: 25,
  updatedAt: "2026-12-27T12:00:00.000Z",
  deletedAt: null,
};

const sampleTombstone: CustomCalendarEvent = {
  ...sampleEvent,
  id: "ev-bus-tombstone",
  updatedAt: "2026-12-27T12:01:00.000Z",
  deletedAt: "2026-12-27T12:01:00.000Z",
};

describe("calendarEventsBus", () => {
  it("supports subscribe, idempotent unsubscribe, and isolates subscriber errors", async () => {
    const bus = createCalendarEventsBus();
    const received: CalendarEventsChangeEvent[] = [];

    const unsubscribeA = bus.subscribe(() => {
      throw new Error("subscriber failure");
    });
    const unsubscribeB = bus.subscribe((event) => {
      received.push(event);
    });

    expect(bus.getSubscriberCount()).toBe(2);

    const payload: CalendarEventsChangeEvent = {
      type: "wiped",
      source: "local",
    };

    await expect(bus.publish(payload)).resolves.toBeUndefined();
    expect(received).toEqual([payload]);

    unsubscribeA();
    unsubscribeA();
    expect(bus.getSubscriberCount()).toBe(1);

    unsubscribeB();
    expect(bus.getSubscriberCount()).toBe(0);
  });

  it("remote subscriber records pending IDs, pushes in background, and clears them on success", async () => {
    const bus = createCalendarEventsBus();
    const remoteRepo = createFakeRepository();

    registerRemoteCalendarSyncSubscriber({
      bus,
      remoteRepository: remoteRepo,
      isOnline: () => true,
      getToken: () => "pat-token",
    });

    await bus.publish({
      type: "upserted",
      source: "local",
      events: [sampleEvent],
      activeEvents: [sampleEvent],
      tombstones: [],
      snapshotActiveEvents: [sampleEvent],
      token: "pat-token",
      courseColors: { 101: "#3366ff" },
      shouldSyncWithServer: true,
    });

    await vi.waitFor(() => {
      expect(remoteRepo.saveChanges).toHaveBeenCalledWith({
        customEvents: [sampleEvent],
        courseColors: { 101: "#3366ff" },
      });
    });

    await vi.waitFor(async () => {
      expect(await getPendingUpdatedCustomEventIds()).toEqual([]);
    });
  });

  it("remote subscriber keeps pending IDs when shouldSyncWithServer is false, offline, or push fails", async () => {
    const bus = createCalendarEventsBus();
    const remoteRepo = createFakeRepository({
      saveChanges: vi.fn<CalendarRepository["saveChanges"]>(async () => {
        throw new Error("network error");
      }),
    });

    registerRemoteCalendarSyncSubscriber({
      bus,
      remoteRepository: remoteRepo,
      isOnline: () => true,
      getToken: () => "pat-token",
    });

    await bus.publish({
      type: "upserted",
      source: "local",
      events: [sampleEvent],
      activeEvents: [sampleEvent],
      tombstones: [],
      snapshotActiveEvents: [sampleEvent],
      shouldSyncWithServer: false,
    });

    expect(remoteRepo.saveChanges).not.toHaveBeenCalled();
    expect(await getPendingUpdatedCustomEventIds()).toContain(sampleEvent.id);

    await bus.publish({
      type: "upserted",
      source: "local",
      events: [sampleEvent],
      activeEvents: [sampleEvent],
      tombstones: [],
      snapshotActiveEvents: [sampleEvent],
      shouldSyncWithServer: true,
    });

    await vi.waitFor(() => {
      expect(remoteRepo.saveChanges).toHaveBeenCalledTimes(1);
    });
    expect(await getPendingUpdatedCustomEventIds()).toContain(sampleEvent.id);
  });

  it("remote subscriber handles local deletions and ignores remote-sourced events", async () => {
    const bus = createCalendarEventsBus();
    const remoteRepo = createFakeRepository();

    registerRemoteCalendarSyncSubscriber({
      bus,
      remoteRepository: remoteRepo,
      isOnline: () => true,
      getToken: () => "pat-token",
    });

    await bus.publish({
      type: "synced",
      source: "remote",
      customEvents: [sampleEvent],
      deletedEventUids: [],
      remoteSynced: true,
    });

    expect(remoteRepo.saveChanges).not.toHaveBeenCalled();
    expect(remoteRepo.deleteEvent).not.toHaveBeenCalled();

    const customUid = formatCustomEventUid("ev-bus-del");
    await bus.publish({
      type: "deleted",
      source: "local",
      uid: customUid,
      customEventId: "ev-bus-del",
      token: "pat-token",
    });

    await vi.waitFor(() => {
      expect(remoteRepo.deleteEvent).toHaveBeenCalledWith(customUid);
    });
    await vi.waitFor(async () => {
      expect(await getPendingDeletedCustomEventIds()).toEqual([]);
    });

    await bus.publish({
      type: "deleted",
      source: "local",
      uid: "canvas-assignment-42",
      customEventId: null,
      token: "pat-token",
    });

    await vi.waitFor(() => {
      expect(remoteRepo.deleteEvent).toHaveBeenCalledWith("canvas-assignment-42");
    });
  });

  it("grader subscriber reacts to active local upserts and remote syncs, ignoring deletes, wipes, and tombstones", async () => {
    const bus = createCalendarEventsBus();
    const syncEvaluations = vi.fn<
      (options?: SyncEvaluationsToGraderOptions) => Promise<GraderEvaluationsSyncSummary>
    >(async () => createEmptyGraderSummary());
    let enabled = true;
    let online = true;

    registerGraderCalendarSyncSubscriber({
      bus,
      syncEvaluations,
      isEnabled: () => enabled,
      isOnline: () => online,
    });

    // Ignored: tombstones only
    await bus.publish({
      type: "upserted",
      source: "local",
      events: [sampleTombstone],
      activeEvents: [],
      tombstones: [sampleTombstone],
      snapshotActiveEvents: [],
    });
    expect(syncEvaluations).not.toHaveBeenCalled();

    // Ignored: deleted and wiped
    await bus.publish({
      type: "deleted",
      source: "local",
      uid: formatCustomEventUid(sampleEvent.id),
      customEventId: sampleEvent.id,
    });
    await bus.publish({
      type: "wiped",
      source: "local",
    });
    expect(syncEvaluations).not.toHaveBeenCalled();

    // Ignored when disabled
    enabled = false;
    await bus.publish({
      type: "upserted",
      source: "local",
      events: [sampleEvent],
      activeEvents: [sampleEvent],
      tombstones: [],
      snapshotActiveEvents: [sampleEvent],
    });
    expect(syncEvaluations).not.toHaveBeenCalled();

    // Ignored when offline
    enabled = true;
    online = false;
    await bus.publish({
      type: "synced",
      source: "remote",
      customEvents: [sampleEvent],
      deletedEventUids: [],
      remoteSynced: false,
    });
    expect(syncEvaluations).not.toHaveBeenCalled();

    // Runs on active local upsert
    online = true;
    const courses = [{ id: 101, name: "Ingeniería de Software II", course_code: "IS2" }];
    await bus.publish({
      type: "upserted",
      source: "local",
      events: [sampleEvent],
      activeEvents: [sampleEvent],
      tombstones: [],
      snapshotActiveEvents: [sampleEvent],
      currentCourses: courses,
    });
    expect(syncEvaluations).toHaveBeenCalledWith({
      events: [sampleEvent],
      currentCourses: courses,
    });

    // Runs full sync on `synced` even when remoteSynced is false (e.g. server sync disabled)
    await bus.publish({
      type: "synced",
      source: "remote",
      customEvents: [sampleEvent],
      deletedEventUids: [],
      remoteSynced: false,
    });
    expect(syncEvaluations).toHaveBeenLastCalledWith();
    expect(syncEvaluations).toHaveBeenCalledTimes(2);
  });

  it("notifies both remote and grader subscribers when creating, editing, and reconciling calendar events", async () => {
    const bus = createCalendarEventsBus();
    const remoteRepo = createFakeRepository();
    const syncEvaluations = vi.fn<
      (options?: SyncEvaluationsToGraderOptions) => Promise<GraderEvaluationsSyncSummary>
    >(async () => createEmptyGraderSummary());

    registerRemoteCalendarSyncSubscriber({
      bus,
      remoteRepository: remoteRepo,
      isOnline: () => true,
      getToken: () => "pat-token",
    });
    registerGraderCalendarSyncSubscriber({
      bus,
      syncEvaluations,
      isEnabled: () => true,
      isOnline: () => true,
    });

    const created = await createCustomCalendarEvent(
      {
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Quiz 1",
        date: "2027-02-01",
        weightPercent: 15,
      },
      {
        token: "pat-token",
        bus,
        currentCourses: [{ id: 101, name: "Ingeniería de Software II", course_code: "IS2" }],
      },
    );

    await vi.waitFor(() => {
      expect(remoteRepo.saveChanges).toHaveBeenCalledTimes(1);
      expect(syncEvaluations).toHaveBeenCalledTimes(1);
    });

    await editCustomCalendarEvent(
      {
        id: created.id,
        courseId: 101,
        courseName: "Ingeniería de Software II",
        title: "Quiz 1 Editado",
        date: "2027-02-02",
        weightPercent: 20,
        fileOrigin: null,
      },
      {
        token: "pat-token",
        bus,
      },
    );

    await vi.waitFor(() => {
      expect(remoteRepo.saveChanges).toHaveBeenCalledTimes(2);
      expect(syncEvaluations).toHaveBeenCalledTimes(2);
    });

    // Deleting notifies remote subscriber only (never Grader).
    await deleteCalendarEvent(formatCustomEventUid(created.id), "pat-token", { bus });
    await vi.waitFor(() => {
      expect(remoteRepo.deleteEvent).toHaveBeenCalledWith(formatCustomEventUid(created.id));
    });
    expect(syncEvaluations).toHaveBeenCalledTimes(2);

    // Reconciling via syncCalendarEventsWithWorker emits `synced`, notifying Grader without echoing a push.
    const saveCallsBeforeSync = vi.mocked(remoteRepo.saveChanges).mock.calls.length;
    await syncCalendarEventsWithWorker("pat-token", {
      remoteRepository: remoteRepo,
      bus,
    });
    await vi.waitFor(() => {
      expect(syncEvaluations).toHaveBeenCalledTimes(3);
    });
    expect(remoteRepo.saveChanges).toHaveBeenCalledTimes(saveCallsBeforeSync);
  });

  it("deduplicates legacy and AI-enriched extracted event duplicates during worker sync and pushes tombstones", async () => {
    const bus = createCalendarEventsBus();
    const localRepo = createFakeRepository();
    const remoteRepo = createFakeRepository();

    await localRepo.saveChanges({
      customEvents: [
        {
          id: "4088-file-387034-1-proyecto-3-aprendizaje-por-refue",
          courseId: 4088,
          courseName: "Inteligencia Artificial",
          title: "Proyecto 3: Aprendizaje por Refuerzo",
          date: "2027-01-07T10:00:00-04:00",
          weightPercent: 20,
          description: "Semana 15: Desarrollo de un juego basado en Aprendizaje por Refuerzo.",
          fileOrigin: "file-387034",
          updatedAt: "2026-12-27T19:00:00.000Z",
          deletedAt: null,
        },
      ],
    });

    await remoteRepo.saveChanges({
      customEvents: [
        {
          id: "4088-file-387034-1-proyecto-3",
          courseId: 4088,
          courseName: "Inteligencia Artificial",
          title: "Proyecto 3",
          date: "2027-01-07T10:00:00-04:00",
          weightPercent: 20,
          description: "Semana 15",
          fileOrigin: "file-387034",
          updatedAt: "2026-12-27T18:00:00.000Z",
          deletedAt: null,
        },
      ],
    });

    const result = await syncCalendarEventsWithWorker("pat-token", {
      localRepository: localRepo,
      remoteRepository: remoteRepo,
      bus,
    });

    expect(result.customEvents).toHaveLength(1);
    expect(result.customEvents[0]?.id).toBe(
      "4088-file-387034-1-proyecto-3-aprendizaje-por-refue",
    );

    const remoteAfter = await remoteRepo.getSnapshot();
    const tombstonedRemote = remoteAfter.customEvents.find(
      (event) => event.id === "4088-file-387034-1-proyecto-3",
    );
    expect(tombstonedRemote?.deletedAt).toBeTruthy();

    const localAfter = await localRepo.getSnapshot();
    const tombstonedLocal = localAfter.customEvents.find(
      (event) => event.id === "4088-file-387034-1-proyecto-3",
    );
    expect(tombstonedLocal?.deletedAt).toBeTruthy();
  });
});
