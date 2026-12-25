import {
  cloneDefaultScheduleCustomization,
  type CustomScheduleBlock,
  type ScheduleBlock,
  type ScheduleImportMeta,
} from "@modulo7/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearActiveDatabaseForTests } from "../../lib/sync/db.ts";
import { localScheduleRepository } from "./scheduleRepository.ts";
import type { RemoteScheduleRepository } from "./remoteScheduleRepository.ts";
import {
  clearScheduleOptimistically,
  saveCustomBlocksOptimistically,
  saveScheduleCustomizationOptimistically,
  saveScheduleOptimistically,
  syncScheduleWithWorker,
} from "./scheduleSync.ts";

const META: ScheduleImportMeta = {
  fileName: "Horario completo 202715.pdf",
  importedAt: "2026-12-22T20:00:00.000Z",
  totalBlocks: 1,
  uniqueNrcs: 1,
  pageCount: 4,
};

const BLOCKS: ScheduleBlock[] = [
  {
    id: "16570-1-480-590",
    nrc: "16570",
    courseName: "Inteligencia Artificial",
    professor: "Lárez Mata, Jesús",
    dayOfWeek: 1,
    startTime: "08:00",
    endTime: "09:50",
    startMinutes: 480,
    endMinutes: 590,
    room: "LBDAT",
  },
];

describe("scheduleRepository and scheduleSync", () => {
  beforeEach(async () => {
    await clearActiveDatabaseForTests();
  });

  it("saves, replaces, and clears schedule atomically in IndexedDB", async () => {
    await localScheduleRepository.save(BLOCKS, META);
    const saved = await localScheduleRepository.getSnapshot();
    expect(saved.meta?.fileName).toBe("Horario completo 202715.pdf");
    expect(saved.blocks).toHaveLength(1);

    await localScheduleRepository.clear();
    const cleared = await localScheduleRepository.getSnapshot();
    expect(cleared.meta).toBeNull();
    expect(cleared.blocks).toEqual([]);
    expect(cleared.deletedAt).not.toBeNull();
  });

  it("does not call remote repository when serverSyncEnabled is false", async () => {
    const remote: RemoteScheduleRepository = {
      getSnapshot: vi.fn<RemoteScheduleRepository["getSnapshot"]>(),
      upsert: vi.fn<RemoteScheduleRepository["upsert"]>(),
      remove: vi.fn<RemoteScheduleRepository["remove"]>(),
    };

    await saveScheduleOptimistically({
      blocks: BLOCKS,
      meta: META,
      token: "tok",
      serverSyncEnabled: false,
      remoteRepository: remote,
    });
    await syncScheduleWithWorker("tok", {
      serverSyncEnabled: false,
      remoteRepository: remote,
    });

    expect(remote.upsert).not.toHaveBeenCalled();
    expect(remote.getSnapshot).not.toHaveBeenCalled();
  });

  it("pulls newer remote schedule and propagates deletions when serverSyncEnabled is true", async () => {
    const remote: RemoteScheduleRepository = {
      getSnapshot: vi.fn<RemoteScheduleRepository["getSnapshot"]>().mockResolvedValue({
        synced: true,
        schedule: {
          meta: META,
          blocks: BLOCKS,
          updatedAt: "2026-12-22T22:00:00.000Z",
          deletedAt: null,
        },
      }),
      upsert: vi.fn<RemoteScheduleRepository["upsert"]>().mockResolvedValue({ synced: true, schedule: null }),
      remove: vi.fn<RemoteScheduleRepository["remove"]>().mockResolvedValue({ synced: true, schedule: null }),
    };

    const pulled = await syncScheduleWithWorker("tok", {
      serverSyncEnabled: true,
      remoteRepository: remote,
    });
    expect(pulled.meta?.fileName).toBe(META.fileName);
    expect(pulled.blocks).toHaveLength(1);

    await clearScheduleOptimistically({
      token: "tok",
      serverSyncEnabled: true,
      remoteRepository: remote,
    });
    expect(remote.remove).toHaveBeenCalledTimes(1);
  });

  it("persists and syncs customBlocks and customization with the server", async () => {
    const upsert = vi.fn<RemoteScheduleRepository["upsert"]>().mockResolvedValue({ synced: true, schedule: null });
    const remote: RemoteScheduleRepository = {
      getSnapshot: vi.fn<RemoteScheduleRepository["getSnapshot"]>().mockResolvedValue({ synced: true, schedule: null }),
      upsert,
      remove: vi.fn<RemoteScheduleRepository["remove"]>().mockResolvedValue({ synced: true, schedule: null }),
    };

    const customBlock: CustomScheduleBlock = {
      id: "custom-lab",
      title: "Laboratorio",
      dayOfWeek: 4,
      startTime: "14:00",
      endTime: "16:00",
      startMinutes: 840,
      endMinutes: 960,
      room: "LBDAT",
      secondaryText: "Práctica",
      color: "#8B5CF6",
    };

    await saveCustomBlocksOptimistically({
      customBlocks: [customBlock],
      token: "tok",
      serverSyncEnabled: true,
      remoteRepository: remote,
    });

    const customization = {
      ...cloneDefaultScheduleCustomization(),
      canvasTheme: "dark_outline" as unknown as "dark_solid",
      blockStyle: "outline" as const,
      cornerStyle: "sharp" as const,
      fieldVisibility: {
        showRoom: false,
        showProfessor: false,
        showNrc: true,
        showCompactRoom: false,
      },
    };

    await saveScheduleCustomizationOptimistically({
      customization: {
        ...customization,
        canvasTheme: "dark_solid",
      },
      token: "tok",
      serverSyncEnabled: true,
      remoteRepository: remote,
    });

    const snapshot = await localScheduleRepository.getSnapshot();
    expect(snapshot.customBlocks).toHaveLength(1);
    expect(snapshot.customBlocks[0]?.title).toBe("Laboratorio");
    expect(snapshot.customization.blockStyle).toBe("outline");
    expect(snapshot.customization.cornerStyle).toBe("sharp");
    expect(snapshot.customization.fieldVisibility.showRoom).toBe(false);
    expect(snapshot.customization.fieldVisibility.showCompactRoom).toBe(false);
    expect(upsert).toHaveBeenCalled();
  });
});
