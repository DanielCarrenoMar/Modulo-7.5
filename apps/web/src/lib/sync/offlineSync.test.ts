import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mswServer } from "../../test/msw.ts";
import { setLastSyncedAt } from "../platform/connectivity.ts";
import {
  syncFavoriteCourseDetailsInBackground,
  syncFavoriteCoursesOffline,
} from "./offlineSync.ts";

describe("offlineSync auto-sync 5-minute cooldown", () => {
  const requests: string[] = [];
  const onRequestStart = ({ request }: { request: Request }) => {
    requests.push(request.url);
  };

  const FIXED_NOW = new Date("2026-12-17T12:00:00.000Z").getTime();

  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(FIXED_NOW);
    localStorage.clear();
    requests.length = 0;
    mswServer.events.on("request:start", onRequestStart);
  });

  afterEach(() => {
    mswServer.events.removeListener("request:start", onRequestStart);
    vi.restoreAllMocks();
  });

  it("skips auto syncFavoriteCoursesOffline when lastSyncedAt is within 5 minutes", async () => {
    setLastSyncedAt(new Date(Date.now() - 2 * 60 * 1000).toISOString());

    const result = await syncFavoriteCoursesOffline("test-token", { trigger: "auto" });

    expect(result).toEqual([]);
    expect(requests).toEqual([]);
  });

  it("runs auto syncFavoriteCoursesOffline when lastSyncedAt is 5 minutes or older", async () => {
    setLastSyncedAt(new Date(Date.now() - 5 * 60 * 1000).toISOString());

    const result = await syncFavoriteCoursesOffline("test-token", { trigger: "auto" });

    expect(result.length).toBeGreaterThan(0);
    expect(requests.length).toBeGreaterThan(0);
  });

  it("runs auto syncFavoriteCoursesOffline when lastSyncedAt is not set", async () => {
    setLastSyncedAt(null);

    const result = await syncFavoriteCoursesOffline("test-token");

    expect(result.length).toBeGreaterThan(0);
    expect(requests.length).toBeGreaterThan(0);
  });

  it("runs manual syncFavoriteCoursesOffline even when lastSyncedAt is within 5 minutes", async () => {
    setLastSyncedAt(new Date(Date.now() - 30 * 1000).toISOString());

    const result = await syncFavoriteCoursesOffline("test-token", { trigger: "manual" });

    expect(result.length).toBeGreaterThan(0);
    expect(requests.length).toBeGreaterThan(0);
  });

  it("skips auto syncFavoriteCourseDetailsInBackground when within 5 minutes, but allows manual", async () => {
    const sampleCourses = [
      {
        id: 101,
        name: "Curso de prueba",
        course_code: "TEST-101",
      },
    ];
    setLastSyncedAt(new Date(Date.now() - 60 * 1000).toISOString());

    await syncFavoriteCourseDetailsInBackground("test-token", sampleCourses, { trigger: "auto" });
    expect(requests).toEqual([]);

    await syncFavoriteCourseDetailsInBackground("test-token", sampleCourses, { trigger: "manual" });
    expect(requests.length).toBeGreaterThan(0);
  });
});
