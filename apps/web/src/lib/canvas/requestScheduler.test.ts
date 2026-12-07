import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getLastCanvasRateLimitRemaining,
  resetCanvasRequestScheduler,
  runWithConcurrency,
  scheduleCanvasRequest,
} from "./requestScheduler.ts";

describe("canvas requestScheduler", () => {
  afterEach(() => {
    resetCanvasRequestScheduler();
    vi.restoreAllMocks();
  });

  it("caps global concurrency and prioritizes high-priority requests", async () => {
    let active = 0;
    let maxActive = 0;
    const executionOrder: string[] = [];
    const resolvers: Array<() => void> = [];

    const launch = (id: string, priority: "high" | "background") =>
      scheduleCanvasRequest({
        method: "GET",
        url: `https://worker.test/canvas/api/v1/${id}`,
        token: "pat-1",
        priority,
        execute: () =>
          new Promise<Response>((resolve) => {
            active += 1;
            maxActive = Math.max(maxActive, active);
            executionOrder.push(id);
            resolvers.push(() => {
              active -= 1;
              resolve(new Response(JSON.stringify({ id }), { status: 200 }));
            });
          }),
      });

    const tasks = [
      launch("bg-1", "background"),
      launch("bg-2", "background"),
      launch("bg-3", "background"),
      launch("bg-4", "background"),
      launch("bg-5", "background"),
      launch("high-1", "high"),
    ];

    // 3 background slots + 1 reserved high-priority slot = 4 max concurrent.
    expect(maxActive).toBeLessThanOrEqual(4);
    expect(executionOrder).toContain("high-1");

    while (resolvers.length > 0) {
      const next = resolvers.shift();
      next?.();
      await Promise.resolve();
    }

    await Promise.all(tasks);
    expect(maxActive).toBeLessThanOrEqual(4);
  });

  it("deduplicates identical in-flight GET requests", async () => {
    let callCount = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const makeRequest = () =>
      scheduleCanvasRequest({
        method: "GET",
        url: "https://worker.test/canvas/api/v1/courses/101",
        token: "pat-1",
        execute: async () => {
          callCount += 1;
          await gate;
          return new Response(JSON.stringify({ id: 101 }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        },
      });

    const p1 = makeRequest();
    const p2 = makeRequest();
    release();

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(callCount).toBe(1);
    await expect(r1.json()).resolves.toEqual({ id: 101 });
    await expect(r2.json()).resolves.toEqual({ id: 101 });
  });

  it("retries idempotent GET requests on 429 and tracks X-Rate-Limit-Remaining", async () => {
    let attempts = 0;

    const response = await scheduleCanvasRequest({
      method: "GET",
      url: "https://worker.test/canvas/api/v1/courses/101/files",
      token: "pat-1",
      retryBaseDelayMs: 1,
      execute: async () => {
        attempts += 1;
        if (attempts === 1) {
          return new Response(JSON.stringify({ errors: [{ message: "Rate limit" }] }), {
            status: 429,
            headers: { "Retry-After": "0" },
          });
        }
        return new Response(JSON.stringify([{ id: 1 }]), {
          status: 200,
          headers: { "X-Rate-Limit-Remaining": "420" },
        });
      },
    });

    expect(attempts).toBe(2);
    expect(response.status).toBe(200);
    expect(getLastCanvasRateLimitRemaining()).toBe(420);
  });

  it("runWithConcurrency limits parallel workers", async () => {
    let active = 0;
    let peak = 0;

    const results = await runWithConcurrency([1, 2, 3, 4, 5], 2, async (value) => {
      active += 1;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active -= 1;
      return value * 2;
    });

    expect(peak).toBeLessThanOrEqual(2);
    expect(results).toEqual([2, 4, 6, 8, 10]);
  });
});
