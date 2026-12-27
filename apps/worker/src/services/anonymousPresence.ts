import type { Context } from "hono";
import type { WorkerHonoEnv } from "../appEnv.ts";
import type {
  ActiveTokenHashEntry,
  PresenceGranularity,
  WorkerStore,
} from "../db/repositories.ts";

const TEXT_ENCODER = new TextEncoder();
const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Venezuela Standard Time (UTC-4) offset for daily active token buckets. */
const VENEZUELA_UTC_OFFSET_MS = 4 * 60 * 60 * 1000;
const HASH_BYTES_LENGTH = 16;
const MAX_SEEN_CACHE_ENTRIES = 5000;

interface BucketCache {
  bucketStart: number;
  seen: Set<string>;
}

export interface AnonymousPresenceRecorder {
  record(
    store: WorkerStore | null,
    secret: string | undefined,
    token: string,
    nowMs: number,
  ): Promise<void>;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

export function computeFifteenMinuteBucketStart(nowMs: number): number {
  return Math.floor(nowMs / FIFTEEN_MINUTES_MS) * FIFTEEN_MINUTES_MS;
}

export function computeDailyBucketStart(nowMs: number): number {
  return (
    Math.floor((nowMs - VENEZUELA_UTC_OFFSET_MS) / DAY_MS) * DAY_MS + VENEZUELA_UTC_OFFSET_MS
  );
}

export async function derivePresenceTokenHash(
  secret: string,
  granularity: PresenceGranularity,
  bucketStart: number,
  token: string,
  cachedKey?: CryptoKey,
): Promise<string> {
  const key =
    cachedKey ??
    (await crypto.subtle.importKey(
      "raw",
      toArrayBuffer(TEXT_ENCODER.encode(secret)),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    ));

  const payload = TEXT_ENCODER.encode(`${granularity}:${bucketStart}:${token}`);
  const signature = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, toArrayBuffer(payload)),
  );
  return bytesToHex(signature.subarray(0, HASH_BYTES_LENGTH));
}

export function createPresenceRecorder(): AnonymousPresenceRecorder {
  let cachedSecret: string | null = null;
  let cachedKey: CryptoKey | null = null;

  const caches: Record<PresenceGranularity, BucketCache> = {
    "15m": { bucketStart: -1, seen: new Set() },
    "1d": { bucketStart: -1, seen: new Set() },
  };

  async function resolveKey(secret: string): Promise<CryptoKey> {
    if (cachedSecret === secret && cachedKey) {
      return cachedKey;
    }
    const key = await crypto.subtle.importKey(
      "raw",
      toArrayBuffer(TEXT_ENCODER.encode(secret)),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    cachedSecret = secret;
    cachedKey = key;
    return key;
  }

  function resetIfBucketChanged(granularity: PresenceGranularity, bucketStart: number): BucketCache {
    const cache = caches[granularity];
    if (cache.bucketStart !== bucketStart) {
      cache.bucketStart = bucketStart;
      cache.seen.clear();
    }
    return cache;
  }

  return {
    async record(store, rawSecret, rawToken, nowMs) {
      const secret = rawSecret?.trim();
      const token = rawToken.trim();
      if (!store || !secret || !token) {
        return;
      }

      try {
        const key = await resolveKey(secret);
        const buckets: Array<{ granularity: PresenceGranularity; bucketStart: number }> = [
          { granularity: "15m", bucketStart: computeFifteenMinuteBucketStart(nowMs) },
          { granularity: "1d", bucketStart: computeDailyBucketStart(nowMs) },
        ];

        const pendingEntries: ActiveTokenHashEntry[] = [];

        for (const { granularity, bucketStart } of buckets) {
          const cache = resetIfBucketChanged(granularity, bucketStart);
          const tokenHash = await derivePresenceTokenHash(
            secret,
            granularity,
            bucketStart,
            token,
            key,
          );

          if (cache.seen.has(tokenHash)) {
            continue;
          }
          if (cache.seen.size < MAX_SEEN_CACHE_ENTRIES) {
            cache.seen.add(tokenHash);
          }
          pendingEntries.push({ granularity, bucketStart, tokenHash });
        }

        if (pendingEntries.length > 0) {
          await store.recordActiveTokenHashes(pendingEntries);
        }
      } catch {
        // Presence tracking must never break proxy traffic or log sensitive tokens/hashes.
      }
    },
  };
}

export function scheduleAnonymousPresence(c: Context<WorkerHonoEnv>, token: string | null): void {
  if (!token) {
    return;
  }
  const store = c.get("store");
  const secret = c.env.ANALYTICS_HMAC_SECRET;
  if (!store || !secret?.trim()) {
    return;
  }

  const recorder = c.get("presenceRecorder");
  const task = recorder.record(store, secret, token, c.get("nowMs"));
  try {
    c.executionCtx.waitUntil(task);
  } catch {
    // Tests or non-Workers runtimes without ExecutionContext can still execute fire-and-forget.
    void task;
  }
}

export async function flushAnonymousPresenceMetrics(
  store: WorkerStore,
  nowMs: number,
): Promise<void> {
  try {
    await store.flushClosedPresenceBuckets("15m", computeFifteenMinuteBucketStart(nowMs));
    await store.flushClosedPresenceBuckets("1d", computeDailyBucketStart(nowMs));
  } catch {
    // Metrics aggregation errors must never interrupt scheduled push/calendar jobs.
  }
}
