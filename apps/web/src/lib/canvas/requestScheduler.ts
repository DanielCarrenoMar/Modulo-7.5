export type CanvasRequestPriority = "high" | "background";

export interface ScheduleCanvasRequestOptions {
  method: string;
  url: string;
  token: string;
  priority?: CanvasRequestPriority;
  signal?: AbortSignal;
  retryBaseDelayMs?: number;
  execute: () => Promise<Response>;
}

const MAX_CONCURRENT_REQUESTS = 4;
const HIGH_PRIORITY_RESERVED_SLOTS = 1;
const MAX_429_RETRIES = 3;
const DEFAULT_RETRY_BASE_DELAY_MS = 1_000;
const MAX_RETRY_DELAY_MS = 10_000;
const LOW_RATE_LIMIT_THRESHOLD = 150;
const CRITICAL_RATE_LIMIT_THRESHOLD = 50;

interface QueuedTask {
  priority: CanvasRequestPriority;
  signal?: AbortSignal;
  run: () => void;
  reject: (reason: unknown) => void;
}

let activeCount = 0;
let cooldownUntil = 0;
let lastRateLimitRemaining: number | null = null;
let backgroundNextAllowedAt = 0;
let cooldownTimer: ReturnType<typeof setTimeout> | null = null;

const highQueue: QueuedTask[] = [];
const backgroundQueue: QueuedTask[] = [];
const inFlightGets = new Map<string, Promise<Response>>();

function createAbortError(): Error {
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) {
    return null;
  }
  const trimmed = headerValue.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(MAX_RETRY_DELAY_MS, Math.round(seconds * 1_000));
  }
  const targetDateMs = Date.parse(trimmed);
  if (Number.isFinite(targetDateMs)) {
    const delta = targetDateMs - Date.now();
    return delta > 0 ? Math.min(MAX_RETRY_DELAY_MS, delta) : 0;
  }
  return null;
}

function computeBackoffMs(
  attempt: number,
  baseDelayMs: number,
  retryAfterHeader: string | null,
): number {
  const retryAfterMs = parseRetryAfterMs(retryAfterHeader);
  if (retryAfterMs !== null) {
    return Math.max(retryAfterMs, 250);
  }
  const exponential = Math.min(MAX_RETRY_DELAY_MS, baseDelayMs * 2 ** attempt);
  const jitter = Math.round(exponential * 0.2 * Math.random());
  return Math.min(MAX_RETRY_DELAY_MS, exponential + jitter);
}

function updateRateLimitState(response: Response): void {
  const remainingRaw = response.headers.get("X-Rate-Limit-Remaining");
  if (remainingRaw === null) {
    return;
  }
  const remaining = Number(remainingRaw);
  if (!Number.isFinite(remaining)) {
    return;
  }
  lastRateLimitRemaining = remaining;
  if (remaining < CRITICAL_RATE_LIMIT_THRESHOLD) {
    backgroundNextAllowedAt = Math.max(backgroundNextAllowedAt, Date.now() + 750);
  } else if (remaining < LOW_RATE_LIMIT_THRESHOLD) {
    backgroundNextAllowedAt = Math.max(backgroundNextAllowedAt, Date.now() + 250);
  }
}

function scheduleDrainAt(targetTimestamp: number): void {
  const delay = Math.max(0, targetTimestamp - Date.now());
  if (cooldownTimer !== null) {
    return;
  }
  cooldownTimer = setTimeout(() => {
    cooldownTimer = null;
    drainQueues();
  }, delay);
}

function pruneAborted(queue: QueuedTask[]): void {
  for (let index = queue.length - 1; index >= 0; index -= 1) {
    const task = queue[index];
    if (task?.signal?.aborted) {
      queue.splice(index, 1);
      task.reject(createAbortError());
    }
  }
}

function drainQueues(): void {
  pruneAborted(highQueue);
  pruneAborted(backgroundQueue);

  const now = Date.now();
  if (now < cooldownUntil) {
    scheduleDrainAt(cooldownUntil);
    return;
  }

  while (activeCount < MAX_CONCURRENT_REQUESTS) {
    if (highQueue.length > 0) {
      const nextHigh = highQueue.shift();
      if (!nextHigh) {
        continue;
      }
      activeCount += 1;
      nextHigh.run();
      continue;
    }

    const maxBackgroundSlots = MAX_CONCURRENT_REQUESTS - HIGH_PRIORITY_RESERVED_SLOTS;
    if (backgroundQueue.length > 0 && activeCount < maxBackgroundSlots) {
      const currentNow = Date.now();
      if (currentNow < backgroundNextAllowedAt) {
        scheduleDrainAt(backgroundNextAllowedAt);
        break;
      }
      const nextBg = backgroundQueue.shift();
      if (!nextBg) {
        continue;
      }
      activeCount += 1;
      nextBg.run();
      continue;
    }

    break;
  }
}

function enqueueSlot(
  priority: CanvasRequestPriority,
  signal: AbortSignal | undefined,
  executor: () => Promise<Response>,
): Promise<Response> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }

  return new Promise<Response>((resolve, reject) => {
    const task: QueuedTask = {
      priority,
      signal,
      reject,
      run: () => {
        if (signal?.aborted) {
          activeCount = Math.max(0, activeCount - 1);
          reject(createAbortError());
          drainQueues();
          return;
        }

        executor()
          .then(resolve, reject)
          .finally(() => {
            activeCount = Math.max(0, activeCount - 1);
            drainQueues();
          });
      },
    };

    if (priority === "high") {
      highQueue.push(task);
    } else {
      backgroundQueue.push(task);
    }
    drainQueues();
  });
}

async function executeWithRetry(options: ScheduleCanvasRequestOptions): Promise<Response> {
  const normalizedMethod = options.method.toUpperCase();
  const isIdempotent = normalizedMethod === "GET" || normalizedMethod === "HEAD";
  const baseDelayMs = options.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS;
  const priority = options.priority ?? "high";

  for (let attempt = 0; attempt <= MAX_429_RETRIES; attempt += 1) {
    const response = await enqueueSlot(priority, options.signal, options.execute);
    updateRateLimitState(response);

    if (response.status !== 429 || !isIdempotent || attempt === MAX_429_RETRIES) {
      return response;
    }

    const delayMs = computeBackoffMs(attempt, baseDelayMs, response.headers.get("Retry-After"));
    cooldownUntil = Math.max(cooldownUntil, Date.now() + delayMs);
    await sleepWithSignal(delayMs, options.signal);
  }

  // Unreachable, satisfies TypeScript control flow.
  return options.execute();
}

export async function scheduleCanvasRequest(
  options: ScheduleCanvasRequestOptions,
): Promise<Response> {
  if (options.signal?.aborted) {
    throw createAbortError();
  }

  const normalizedMethod = options.method.toUpperCase();
  const canDedupe = normalizedMethod === "GET" && !options.signal;
  const dedupeKey = canDedupe ? `${options.token}::${options.url}` : null;

  if (dedupeKey) {
    const existing = inFlightGets.get(dedupeKey);
    if (existing) {
      const response = await existing;
      return typeof response.clone === "function" ? response.clone() : response;
    }

    const promise = executeWithRetry(options).finally(() => {
      if (inFlightGets.get(dedupeKey) === promise) {
        inFlightGets.delete(dedupeKey);
      }
    });
    inFlightGets.set(dedupeKey, promise);

    const response = await promise;
    return typeof response.clone === "function" ? response.clone() : response;
  }

  return executeWithRetry(options);
}

export async function runWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) {
    return [];
  }
  const effectiveLimit = Math.max(1, Math.min(limit, items.length));
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      const item = items[currentIndex];
      if (item !== undefined) {
        results[currentIndex] = await worker(item, currentIndex);
      }
    }
  }

  await Promise.all(Array.from({ length: effectiveLimit }, () => runWorker()));
  return results;
}

export function getLastCanvasRateLimitRemaining(): number | null {
  return lastRateLimitRemaining;
}

export function resetCanvasRequestScheduler(): void {
  activeCount = 0;
  cooldownUntil = 0;
  lastRateLimitRemaining = null;
  backgroundNextAllowedAt = 0;
  if (cooldownTimer !== null) {
    clearTimeout(cooldownTimer);
    cooldownTimer = null;
  }
  highQueue.length = 0;
  backgroundQueue.length = 0;
  inFlightGets.clear();
}
