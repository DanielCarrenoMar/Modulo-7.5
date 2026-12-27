import {
  getCustomEventTimestampMs,
  type CanvasCourse,
  type CustomCalendarEvent,
} from "@modulo7/shared";
import { getStoredPat } from "../auth/canvasSession.ts";
import { getGraderSyncConfig } from "../external/grader/graderService.ts";
import { syncEvaluationsToGrader } from "../external/grader/graderSyncService.ts";
import { saveCustomCalendarEvents } from "./calendarSyncService.ts";
import { localCalendarRepository } from "./localCalendarRepository.ts";

export type CustomCalendarEventDraft = Omit<CustomCalendarEvent, "updatedAt" | "deletedAt">;

export type NewCustomCalendarEventInput = Omit<
  CustomCalendarEvent,
  "id" | "updatedAt" | "deletedAt"
>;

export interface ApplyCustomCalendarEventEditsOptions {
  events?: readonly CustomCalendarEventDraft[];
  tombstones?: readonly CustomCalendarEventDraft[];
  existingEvents?: readonly CustomCalendarEvent[];
  token?: string;
  courseColors?: Readonly<Record<number, string>>;
  shouldSyncWithServer?: boolean;
  currentCourses?: readonly CanvasCourse[];
  syncToGrader?: boolean;
  nowMillis?: number;
}

export interface ApplyCustomCalendarEventEditsResult {
  savedEvents: CustomCalendarEvent[];
  savedTombstones: CustomCalendarEvent[];
  activeEvents: CustomCalendarEvent[];
}

function generateManualCustomEventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `manual-${crypto.randomUUID()}`;
  }
  return `manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function buildNextUpdatedAtIso(
  eventId: string,
  existingById: ReadonlyMap<string, CustomCalendarEvent>,
  baseNowMillis: number,
): string {
  const existing = existingById.get(eventId);
  const existingMs = existing ? getCustomEventTimestampMs(existing) : null;
  const nextMs =
    existingMs !== null && existingMs >= baseNowMillis ? existingMs + 1 : baseNowMillis;
  return (Reflect.construct(Date, [nextMs]) as Date).toISOString();
}

/**
 * Central mutation pipeline for all local custom calendar event creations, edits,
 * AI/document extractions, imports, and soft-deletions.
 *
 * Guarantees:
 * - Always generates a fresh monotonic `updatedAt` timestamp centrally.
 * - Persists optimistically to IndexedDB, React Query, and Worker sync.
 * - Propagates stamped active edits to Grader when evaluation sync is enabled.
 */
export async function applyCustomCalendarEventEdits({
  events = [],
  tombstones = [],
  existingEvents,
  token,
  courseColors,
  shouldSyncWithServer = true,
  currentCourses,
  syncToGrader = true,
  nowMillis = Date.now(),
}: ApplyCustomCalendarEventEditsOptions): Promise<ApplyCustomCalendarEventEditsResult> {
  if (events.length === 0 && tombstones.length === 0) {
    return {
      savedEvents: [],
      savedTombstones: [],
      activeEvents: [],
    };
  }

  const snapshotEvents =
    existingEvents ?? (await localCalendarRepository.getSnapshot()).customEvents;
  const existingById = new Map<string, CustomCalendarEvent>(
    snapshotEvents.map((event) => [event.id, event]),
  );

  const savedTombstones: CustomCalendarEvent[] = tombstones.map((tombstone) => {
    const updatedAt = buildNextUpdatedAtIso(tombstone.id, existingById, nowMillis);
    return {
      ...tombstone,
      updatedAt,
      deletedAt: updatedAt,
    };
  });

  const savedEvents: CustomCalendarEvent[] = events.map((event) => {
    const updatedAt = buildNextUpdatedAtIso(event.id, existingById, nowMillis);
    return {
      ...event,
      updatedAt,
      deletedAt: null,
    };
  });

  const combinedPayload = [...savedTombstones, ...savedEvents];
  const resolvedToken = token ?? getStoredPat() ?? "";
  const activeEvents = await saveCustomCalendarEvents({
    events: combinedPayload,
    token: resolvedToken,
    ...(courseColors ? { courseColors } : {}),
    shouldSyncWithServer,
  });

  if (syncToGrader && savedEvents.length > 0 && getGraderSyncConfig().syncEvaluationsEnabled) {
    void syncEvaluationsToGrader({
      events: savedEvents,
      ...(currentCourses ? { currentCourses } : {}),
    }).catch(() => {
      // Best-effort background sync to Grader.
    });
  }

  return {
    savedEvents,
    savedTombstones,
    activeEvents,
  };
}

export async function editCustomCalendarEvent(
  event: CustomCalendarEventDraft,
  options: Omit<ApplyCustomCalendarEventEditsOptions, "events" | "tombstones"> = {},
): Promise<CustomCalendarEvent> {
  const result = await applyCustomCalendarEventEdits({
    ...options,
    events: [event],
  });
  return result.savedEvents[0]!;
}

export async function createCustomCalendarEvent(
  newEvent: NewCustomCalendarEventInput,
  options: Omit<ApplyCustomCalendarEventEditsOptions, "events" | "tombstones"> = {},
): Promise<CustomCalendarEvent> {
  const record: CustomCalendarEventDraft = {
    id: generateManualCustomEventId(),
    ...newEvent,
    fileOrigin: newEvent.fileOrigin ?? null,
  };
  const result = await applyCustomCalendarEventEdits({
    ...options,
    events: [record],
  });
  return result.savedEvents[0]!;
}

export async function softDeleteCustomCalendarEvents(
  tombstones: readonly CustomCalendarEventDraft[],
  options: Omit<ApplyCustomCalendarEventEditsOptions, "events" | "tombstones"> = {},
): Promise<CustomCalendarEvent[]> {
  const result = await applyCustomCalendarEventEdits({
    ...options,
    tombstones,
    syncToGrader: false,
  });
  return result.savedTombstones;
}
