import { describe, expect, it, vi } from "vitest";
import { createWorkerHandler } from "../index.ts";
import { createInMemoryWorkerStore } from "../test/mockStore.ts";
import {
  computeDailyBucketStart,
  computeFifteenMinuteBucketStart,
  createPresenceRecorder,
  derivePresenceTokenHash,
  flushAnonymousPresenceMetrics,
} from "./anonymousPresence.ts";

function createMockExecutionContext(): {
  ctx: ExecutionContext;
  waitUntilPromises: Promise<unknown>[];
} {
  const waitUntilPromises: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(promise: Promise<unknown>) {
      waitUntilPromises.push(promise);
    },
    passThroughOnException() {
      // noop
    },
    props: {},
  } as unknown as ExecutionContext;
  return { ctx, waitUntilPromises };
}

describe("anonymousPresence", () => {
  const secret = "test-analytics-hmac-secret-value";
  // 2026-12-27T17:20:00-04:00 == 2026-12-27T21:20:00Z
  const baseNowMs = Date.parse("2026-12-27T21:20:00.000Z");

  it("computes aligned 15-minute and UTC-4 daily bucket starts", () => {
    expect(computeFifteenMinuteBucketStart(baseNowMs)).toBe(
      Date.parse("2026-12-27T21:15:00.000Z"),
    );
    expect(computeDailyBucketStart(baseNowMs)).toBe(
      Date.parse("2026-12-27T04:00:00.000Z"),
    );
    // 2026-12-27T23:59:00-04:00 == 2026-12-28T03:59:00Z (still Dec 27 in VET)
    expect(computeDailyBucketStart(Date.parse("2026-12-28T03:59:00.000Z"))).toBe(
      Date.parse("2026-12-27T04:00:00.000Z"),
    );
    // 2026-12-28T00:00:00-04:00 == 2026-12-28T04:00:00Z (rolls over to Dec 28 in VET)
    expect(computeDailyBucketStart(Date.parse("2026-12-28T04:00:00.000Z"))).toBe(
      Date.parse("2026-12-28T04:00:00.000Z"),
    );
  });

  it("derives deterministic 16-byte hex HMAC hashes isolated by bucket, granularity, and secret", async () => {
    const bucket15 = computeFifteenMinuteBucketStart(baseNowMs);
    const nextBucket15 = bucket15 + 15 * 60 * 1000;
    const bucket1d = computeDailyBucketStart(baseNowMs);

    const h1 = await derivePresenceTokenHash(secret, "15m", bucket15, "pat-alpha");
    const h2 = await derivePresenceTokenHash(secret, "15m", bucket15, "pat-alpha");
    const hNextBucket = await derivePresenceTokenHash(secret, "15m", nextBucket15, "pat-alpha");
    const hDaily = await derivePresenceTokenHash(secret, "1d", bucket1d, "pat-alpha");
    const hOtherSecret = await derivePresenceTokenHash("other-secret", "15m", bucket15, "pat-alpha");
    const hOtherToken = await derivePresenceTokenHash(secret, "15m", bucket15, "pat-beta");

    expect(h1).toMatch(/^[0-9a-f]{32}$/);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(hNextBucket);
    expect(h1).not.toBe(hDaily);
    expect(h1).not.toBe(hOtherSecret);
    expect(h1).not.toBe(hOtherToken);
  });

  it("no-ops when secret or store is missing", async () => {
    const store = createInMemoryWorkerStore();
    const recorder = createPresenceRecorder();

    await recorder.record(store, undefined, "pat-alpha", baseNowMs);
    await recorder.record(store, "   ", "pat-alpha", baseNowMs);
    await recorder.record(null, secret, "pat-alpha", baseNowMs);

    expect(store.snapshot().activeTokenHashes).toEqual([]);
  });

  it("deduplicates repeated token sightings in memory per isolate and flushes closed buckets", async () => {
    const store = createInMemoryWorkerStore();
    const recordSpy = vi.spyOn(store, "recordActiveTokenHashes");
    const recorder = createPresenceRecorder();

    // Same token twice in the same 15m bucket -> single store write
    await recorder.record(store, secret, "pat-alpha", baseNowMs);
    await recorder.record(store, secret, "pat-alpha", baseNowMs + 60_000);
    expect(recordSpy).toHaveBeenCalledTimes(1);

    // Distinct token in the same bucket -> second write with 2 entries (15m + 1d)
    await recorder.record(store, secret, "pat-beta", baseNowMs + 120_000);
    expect(recordSpy).toHaveBeenCalledTimes(2);
    expect(store.snapshot().activeTokenHashes).toHaveLength(4); // 2 tokens * (15m + 1d)

    // Same token in the NEXT 15m bucket -> writes only new 15m hash (1d already seen in memory)
    const next15mNow = baseNowMs + 15 * 60 * 1000;
    await recorder.record(store, secret, "pat-alpha", next15mNow);
    expect(recordSpy).toHaveBeenCalledTimes(3);
    expect(recordSpy.mock.calls[2]?.[0]).toHaveLength(1);
    expect(recordSpy.mock.calls[2]?.[0]?.[0]?.granularity).toBe("15m");

    // Flushing at next15mNow closes previous 15m bucket (2 unique tokens), keeps open 15m & 1d
    await flushAnonymousPresenceMetrics(store, next15mNow);
    const snapAfter15m = store.snapshot();
    expect(snapAfter15m.concurrentMetrics).toEqual([
      {
        granularity: "15m",
        bucketStart: computeFifteenMinuteBucketStart(baseNowMs),
        uniqueTokens: 2,
      },
    ]);
    expect(
      snapAfter15m.activeTokenHashes.filter((h) => h.granularity === "15m"),
    ).toHaveLength(1);
    expect(
      snapAfter15m.activeTokenHashes.filter((h) => h.granularity === "1d"),
    ).toHaveLength(2);

    // Flushing on the next day closes both open buckets
    const nextDayNow = Date.parse("2026-12-28T04:05:00.000Z");
    await flushAnonymousPresenceMetrics(store, nextDayNow);
    const snapAfterDay = store.snapshot();
    expect(snapAfterDay.activeTokenHashes).toEqual([]);
    expect(snapAfterDay.concurrentMetrics).toEqual([
      {
        granularity: "15m",
        bucketStart: computeFifteenMinuteBucketStart(baseNowMs),
        uniqueTokens: 2,
      },
      {
        granularity: "15m",
        bucketStart: computeFifteenMinuteBucketStart(next15mNow),
        uniqueTokens: 1,
      },
      {
        granularity: "1d",
        bucketStart: computeDailyBucketStart(baseNowMs),
        uniqueTokens: 2,
      },
    ]);
  });

  it("tracks only successful authenticated proxy requests via waitUntil and flushes on scheduled", async () => {
    let nowMs = baseNowMs;
    const store = createInMemoryWorkerStore();
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const auth = headers.get("Authorization");
      if (auth === "Bearer invalid-token") {
        return new Response(JSON.stringify({ errors: [{ message: "Invalid access token" }] }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (!auth) {
        return new Response(JSON.stringify({ error: "unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const worker = createWorkerHandler({
      store,
      fetchImpl: fetchImpl as typeof fetch,
      now: () => nowMs,
      sendWebPush: async () => {},
    });

    const env = { ANALYTICS_HMAC_SECRET: secret };

    // 1. Valid 200 request -> recorded in waitUntil
    const { ctx: ctx1, waitUntilPromises: p1 } = createMockExecutionContext();
    const res1 = await worker.fetch(
      new Request("https://worker.test/canvas/api/v1/courses", {
        headers: { Authorization: "Bearer pat-student-1" },
      }),
      env,
      ctx1,
    );
    expect(res1.status).toBe(200);
    await Promise.all(p1);
    expect(store.snapshot().activeTokenHashes).toHaveLength(2);

    // 2. Invalid token (401) -> NOT recorded
    const { ctx: ctx2, waitUntilPromises: p2 } = createMockExecutionContext();
    const res2 = await worker.fetch(
      new Request("https://worker.test/canvas/api/v1/courses", {
        headers: { Authorization: "Bearer invalid-token" },
      }),
      env,
      ctx2,
    );
    expect(res2.status).toBe(401);
    await Promise.all(p2);
    expect(store.snapshot().activeTokenHashes).toHaveLength(2);

    // 3. Missing auth header -> NOT recorded
    const { ctx: ctx3, waitUntilPromises: p3 } = createMockExecutionContext();
    await worker.fetch(new Request("https://worker.test/canvas/api/v1/courses"), env, ctx3);
    await Promise.all(p3);
    expect(store.snapshot().activeTokenHashes).toHaveLength(2);

    // 4. Advance to next 15m window and run scheduled cron -> aggregates and deletes 15m hash
    nowMs = baseNowMs + 15 * 60 * 1000;
    await worker.scheduled({} as ScheduledController, env);

    const snap = store.snapshot();
    expect(snap.concurrentMetrics).toEqual([
      {
        granularity: "15m",
        bucketStart: computeFifteenMinuteBucketStart(baseNowMs),
        uniqueTokens: 1,
      },
    ]);
    expect(snap.activeTokenHashes.every((h) => h.granularity === "1d")).toBe(true);
  });
});
